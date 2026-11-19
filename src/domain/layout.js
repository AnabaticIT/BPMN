import dagre from "@dagrejs/dagre";
import {
  allLanes,
  collaboration,
  create,
  is,
  moddle,
  processes,
  walk,
} from "./model";
import { dimensions, labelDimensions, profile } from "./rules";
import { intersects, makeRouter } from "./router";
import { returnChainEdges } from "./ranking";
import { compactTracks } from "./compaction";
import { primaryPath } from "./spine";
import { packTracks } from "./packing";

const snap = (n) => Math.ceil(n / 20) * 20;
const externalLabel = (e) =>
  ["event", "data", "gateway"].includes(profile(e)?.shape) && e.name;
export function layout(definitions) {
  const shapes = [],
    connections = [],
    labels = [];
  const scopeCache = new Map();
  const oldShapes = new Map(
    (definitions.diagrams?.[0]?.plane?.planeElement || [])
      .filter((e) => isDIShape(e))
      .map((e) => [e.bpmnElement?.id, e]),
  );
  function scopeLayout(scope, originX, originY, asPool = false) {
    if (scopeCache.has(scope)) return scopeCache.get(scope);
    let failure;
    for (let density = 0; density < 4; density++) {
      try {
        const result = scopeAtDensity(scope, originX, originY, asPool, density);
        scopeCache.set(scope, result);
        return result;
      } catch (error) {
        if (error.code !== "LAYOUT_SPACE") throw error;
        failure = error;
      }
    }
    throw new Error(
      `Automatic layout could not safely route ${scope.name || "this process"} after expanding its spacing. The edit has not been applied. ${failure.message}`,
    );
  }
  function scopeAtDensity(scope, originX, originY, asPool, density) {
    const nodes = [
      ...(scope.flowElements || []).filter(
        (e) => !is(e, "SequenceFlow") && !is(e, "DataObject"),
      ),
      ...(scope.artifacts || []).filter(
        (e) => is(e, "TextAnnotation") || is(e, "Group"),
      ),
    ].filter((e) => !is(e, "BoundaryEvent"));
    if (nodes.length > 250)
      throw new Error(
        "Use subprocesses to keep each process scope under 250 elements.",
      );
    const boundaries = (scope.flowElements || []).filter((e) =>
      is(e, "BoundaryEvent"),
    );
    const edges = [
      ...(scope.flowElements || []).filter((e) => is(e, "SequenceFlow")),
      ...(scope.artifacts || []).filter((e) => is(e, "Association")),
    ];
    const sizes = new Map();
    for (const node of nodes) {
      if (!profile(node) && !is(node, "Group"))
        throw new Error(
          `Automatic layout does not yet support ${node.$type}. The original file has not been replaced.`,
        );
      if (is(node, "Group"))
        throw new Error(
          "BPMN groups are not yet supported by automatic layout. Remove the group in the source tool before importing.",
        );
      if (is(node, "SubProcess") && node.flowElements?.length) {
        const nested = scopeLayout(node, 0, 0);
        sizes.set(node.id, [
          Math.max(240, nested.width),
          Math.max(180, nested.height),
          nested,
        ]);
      } else sizes.set(node.id, dimensions(node));
    }
    const returns = returnChainEdges(nodes, edges);
    const returnOnly = new Set(
      nodes.filter((node) => {
        const incident = edges.filter(
          (e) =>
            is(e, "SequenceFlow") &&
            (e.sourceRef === node || e.targetRef === node),
        );
        return incident.length && incident.every((e) => returns.has(e.id));
      }),
    );
    // Co-rank simple one-task returns initially. The compactor also aligns
    // longer runs without adding their length to the forward path's columns.
    const anchors = new Map();
    const lanesForRanking = allLanes(scope).filter(
      (l) => !l.childLaneSet?.lanes?.length,
    );
    for (const node of nodes) {
      const incoming = edges.filter((e) => e.targetRef === node);
      const outgoing = edges.filter((e) => e.sourceRef === node);
      if (!is(node, "Task") || incoming.length !== 1 || outgoing.length !== 1)
        continue;
      const before = incoming[0],
        after = outgoing[0];
      if (
        !returns.has(before.id) ||
        !returns.has(after.id) ||
        !is(before.sourceRef, "Gateway") ||
        !is(after.targetRef, "FlowNode") ||
        (after.targetRef.outgoing || []).every((e) => returns.has(e.id))
      )
        continue;
      const ownLane = lanesForRanking.find((l) =>
        l.flowNodeRef?.includes(node),
      );
      const targetLane = lanesForRanking.find((l) =>
        l.flowNodeRef?.includes(after.targetRef),
      );
      if (ownLane && targetLane && ownLane !== targetLane)
        anchors.set(node.id, after.targetRef.id);
    }
    const rankId = (id) => anchors.get(id) || id;
    const rankNode = (node) => g.node(rankId(node.id));
    const g = new dagre.graphlib.Graph({ multigraph: true });
    g.setGraph({
      rankdir: "LR",
      nodesep: 80 + density * 40,
      ranksep: 70 + density * 80,
      edgesep: 30,
      marginx: 0,
      marginy: 0,
    });
    g.setDefaultEdgeLabel(() => ({}));
    for (const n of nodes) {
      const [width, height] = sizes.get(n.id);
      const [lw, lh] = externalLabel(n) ? labelDimensions(n.name) : [0, 0];
      const key = rankId(n.id),
        previous = g.node(key);
      g.setNode(key, {
        width:
          Math.max(width, lw, previous?.width || 0) +
          (boundaries.some((b) => b.attachedToRef === n) ? 160 : 0),
        height: Math.max(height + lh + 20, previous?.height || 0),
      });
    }
    for (const e of edges)
      if (
        g.hasNode(rankId(e.sourceRef?.id)) &&
        g.hasNode(rankId(e.targetRef?.id)) &&
        rankId(e.sourceRef.id) !== rankId(e.targetRef.id)
      )
        g.setEdge(
          rankId(returns.has(e.id) ? e.targetRef.id : e.sourceRef.id),
          rankId(returns.has(e.id) ? e.sourceRef.id : e.targetRef.id),
          {
            weight:
              returns.has(e.id) &&
              is(e.sourceRef, "Task") &&
              is(e.targetRef, "Task") &&
              (e.targetRef.outgoing || []).some((f) => returns.has(f.id))
                ? 16
                : 1,
          },
          e.id,
        );
    dagre.layout(g);
    const primary = primaryPath(
      nodes,
      edges,
      returns,
      (node) => rankNode(node).x,
    );
    const lanes = allLanes(scope),
      leaves = lanes.filter((l) => !l.childLaneSet?.lanes?.length);
    const rows = leaves.length ? [...leaves] : [null];
    const inLane = (node, lane) => {
      if (lane.flowNodeRef?.includes(node)) return true;
      if (is(node, "FlowNode")) return false;
      return edges.some(
        (e) =>
          (e.targetRef === node && lane.flowNodeRef?.includes(e.sourceRef)) ||
          (e.sourceRef === node && lane.flowNodeRef?.includes(e.targetRef)),
      );
    };
    const unassigned = nodes.filter((n) => !leaves.some((l) => inLane(n, l)));
    if (leaves.length && unassigned.length) rows.push(null);
    const localShapes = [],
      localConnections = [],
      localLabels = [],
      packedTracks = [];
    const laneDepth = (lane) => {
      let depth = 0,
        parent = lane.$parent?.$parent;
      while (is(parent, "Lane")) {
        depth++;
        parent = parent.$parent?.$parent;
      }
      return depth;
    };
    const maxDepth = Math.max(0, ...lanes.map(laneDepth));
    const leftPadding = (asPool ? 100 : 60) + maxDepth * 30;
    const edgeLabelSpace = Math.max(
      20,
      ...edges
        .filter((e) => e.name)
        .map((e) => labelDimensions(e.name, true)[1]),
    );
    const hasBacktrack = edges.some(
      (e) =>
        e.sourceRef &&
        e.targetRef &&
        g.hasNode(rankId(e.sourceRef.id)) &&
        g.hasNode(rankId(e.targetRef.id)) &&
        rankNode(e.sourceRef).x > rankNode(e.targetRef).x,
    );
    const contentTop = is(scope, "SubProcess") ? 40 : 0;
    let y = contentTop + (leaves.length ? 0 : 40);
    const laneBounds = new Map();
    for (const lane of rows) {
      const members = nodes.filter((n) =>
        lane ? inLane(n, lane) : unassigned.includes(n),
      );
      const interval = (node) => {
        const width = sizes.get(node.id)[0],
          center = Math.round((leftPadding + rankNode(node).x) / 10) * 10;
        return [center - width / 2, center + width / 2];
      };
      const tracks = packTracks(members, edges, {
        interval,
        rankY: (node) => rankNode(node).y,
        primary,
        returnOnly,
      }).map((track) => ({
        nodes: track.map((node) => {
          const [width, height, nested] = sizes.get(node.id);
          return {
            element: node,
            x: interval(node)[0],
            y: 0,
            width,
            height,
            nested,
          };
        }),
      }));
      const top = y;
      if (!tracks.length) y += 140;
      for (const track of tracks) {
        packedTracks.push(track.nodes);
        const nodeHeight = Math.max(...track.nodes.map((r) => r.height));
        const contentHeight = Math.max(
          ...track.nodes.map(
            (r) =>
              (nodeHeight + r.height) / 2 +
              (externalLabel(r.element)
                ? labelDimensions(r.element.name)[1] + 10
                : 0) +
              boundaries.filter((b) => b.attachedToRef === r.element).length *
                60,
          ),
        );
        const needsGutter =
          hasBacktrack &&
          (is(scope, "SubProcess") || g.graph().width > 3000 || density > 0);
        const padding =
          (needsGutter ? 60 : 40) + Math.max(0, edgeLabelSpace - 20);
        const h =
          Math.max(160, snap(contentHeight + padding + 30)) + density * 80;
        for (const r of track.nodes) {
          r.y =
            Math.round((y + padding + (nodeHeight - r.height) / 2) / 10) * 10;
          localShapes.push(r);
        }
        y += h;
      }
      if (lane?.name)
        y = Math.max(y, top + snap(Math.ceil(lane.name.length / 2) * 7 + 40));
      if (lane)
        laneBounds.set(lane.id, {
          element: lane,
          x: 30 + laneDepth(lane) * 30,
          y: top,
          height: y - top,
        });
    }
    const extent = (s) => {
      const labelWidth = externalLabel(s.element)
        ? labelDimensions(s.element.name)[0]
        : 0;
      const half = Math.max(s.width, labelWidth) / 2;
      return {
        left: half,
        right:
          half +
          (boundaries.some((b) => b.attachedToRef === s.element) ? 160 : 0),
      };
    };
    compactTracks({
      tracks: packedTracks,
      edges,
      returns,
      left: leftPadding,
      gap: 70 + density * 80,
      extent,
    });
    const width = snap(
      Math.max(
        660,
        ...localShapes.map((r) => r.x + r.width / 2 + extent(r).right + 100),
      ),
    );
    const height = snap(y + (leaves.length ? 0 : 50));
    if (leaves.length) {
      for (const lane of lanes.toReversed()) {
        if (lane.childLaneSet?.lanes?.length) {
          const children = lane.childLaneSet.lanes
            .map((l) => laneBounds.get(l.id))
            .filter(Boolean);
          if (children.length)
            laneBounds.set(lane.id, {
              element: lane,
              x: 30 + laneDepth(lane) * 30,
              y: Math.min(...children.map((b) => b.y)),
              height:
                Math.max(...children.map((b) => b.y + b.height)) -
                Math.min(...children.map((b) => b.y)),
            });
        }
      }
    }
    for (const b of boundaries) {
      const parent = localShapes.find((r) => r.element === b.attachedToRef);
      if (!parent)
        throw new Error(
          "A boundary event must be attached to an activity in its process scope.",
        );
      const index = boundaries
        .filter((e) => e.attachedToRef === b.attachedToRef)
        .indexOf(b);
      if ((index + 1) * 60 > parent.width - 10) {
        parent.width = snap((index + 1) * 60 + 20);
        throw new Error(
          "This activity has too many boundary events for its reserved space. Use a subprocess to separate handlers.",
        );
      }
      localShapes.push({
        element: b,
        x: parent.x + 20 + index * 60,
        y: parent.y + parent.height - 20,
        width: 40,
        height: 40,
      });
    }
    for (const r of localShapes)
      if (externalLabel(r.element)) {
        const [width, height] = labelDimensions(r.element.name);
        const host = is(r.element, "BoundaryEvent")
          ? localShapes.find((s) => s.element === r.element.attachedToRef)
          : null;
        const boundaryIndex = host
          ? boundaries
              .filter((b) => b.attachedToRef === host.element)
              .indexOf(r.element)
          : 0;
        const label = {
          x: host ? host.x + host.width + 20 : r.x + r.width / 2 - width / 2,
          y: host
            ? host.y + host.height + 40 + boundaryIndex * 50
            : r.y + r.height + 10,
          width,
          height,
          element: r.element,
        };
        localLabels.push(label);
        r.label = label;
      }
    const byId = new Map(localShapes.map((s) => [s.element.id, s]));
    const orderedEdges = edges.toSorted(
      (a, b) => Number(returns.has(a.id)) - Number(returns.has(b.id)),
    );
    const plannedEdges = orderedEdges.map((e) => {
      const source = byId.get(e.sourceRef?.id),
        target = byId.get(e.targetRef?.id);
      return {
        source,
        target,
        returning: returns.has(e.id),
        straight:
          source &&
          target &&
          source.y + source.height / 2 === target.y + target.height / 2 &&
          (primary.edges.has(e.id) ||
            (e.sourceRef.outgoing?.length === 1 &&
              e.targetRef.incoming?.length === 1)),
      };
    });
    if (plannedEdges.some((e) => !e.source || !e.target))
      throw new Error("A connection points outside its process scope.");
    const separators = [...laneBounds.values()].flatMap((lane) => [
      { x: lane.x, y: lane.y, width: width - lane.x },
      { x: lane.x, y: lane.y + lane.height, width: width - lane.x },
    ]);
    const route = makeRouter(
      [...localShapes, ...localLabels],
      {
        x: asPool ? 75 : 20,
        y: contentTop + 10,
        width: width - (asPool ? 100 : 40),
        height: height - contentTop - 20,
      },
      plannedEdges,
      [],
      separators,
    );
    for (const edge of orderedEdges) {
      const source = byId.get(edge.sourceRef?.id),
        target = byId.get(edge.targetRef?.id);
      if (!source || !target)
        throw new Error(
          "A connection points outside its process scope. Fix the source BPMN before importing.",
        );
      const points = route(source, target);
      localConnections.push({ element: edge, points });
    }
    // Place labels after every line is known, including later-routed returns.
    // Text must not be laid over another connector or a subprocess title.
    for (const r of localConnections) {
      const edge = r.element,
        points = r.points;
      if (edge.name) {
        const segments = points
          .slice(1)
          .map((p, i) => ({
            a: points[i],
            b: p,
            length: Math.abs(points[i].x - p.x) + Math.abs(points[i].y - p.y),
          }))
          .toSorted((a, b) => b.length - a.length);
        const [lw, lh] = labelDimensions(edge.name, true);
        search: for (const s of segments) {
          const horizontal = s.a.y === s.b.y;
          for (const t of [0.5, 0.25, 0.75, 0.1, 0.9])
            for (const shift of [-30, 20, -50, 40, -70, 60, -90, 80]) {
              const label = {
                element: edge,
                x:
                  Math.round(
                    (s.a.x + (s.b.x - s.a.x) * t - (horizontal ? lw / 2 : -8)) /
                      10,
                  ) * 10,
                y:
                  Math.round(
                    (s.a.y +
                      (s.b.y - s.a.y) * t +
                      shift -
                      (shift < 0 ? lh - 20 : 0)) /
                      10,
                  ) * 10,
                width: lw,
                height: lh,
              };
              if (
                label.x < 75 ||
                label.y < contentTop + 10 ||
                label.x + label.width > width ||
                label.y + label.height > height ||
                separators.some(
                  (s) =>
                    s.y >= label.y - 5 && s.y <= label.y + label.height + 5,
                )
              )
                continue;
              if (
                ![...localShapes, ...localLabels].some((o) =>
                  intersects(label, o, 5),
                ) &&
                !localConnections.some((connection) =>
                  connection.points.slice(1).some((b, i) => {
                    const a = connection.points[i],
                      pad = 3;
                    return a.x === b.x
                      ? a.x >= label.x - pad &&
                          a.x <= label.x + label.width + pad &&
                          Math.max(a.y, b.y) >= label.y - pad &&
                          Math.min(a.y, b.y) <= label.y + label.height + pad
                      : a.y >= label.y - pad &&
                          a.y <= label.y + label.height + pad &&
                          Math.max(a.x, b.x) >= label.x - pad &&
                          Math.min(a.x, b.x) <= label.x + label.width + pad;
                  }),
                )
              ) {
                r.label = label;
                localLabels.push(label);
                break search;
              }
            }
        }
        if (!r.label) {
          const error = new Error("A connection label needs more space.");
          error.code = "LAYOUT_SPACE";
          throw error;
        }
      }
    }
    const offsetShape = (s, x, y) => {
      const out = { ...s, x: s.x + x, y: s.y + y };
      if (s.label)
        out.label = { ...s.label, x: s.label.x + x, y: s.label.y + y };
      return out;
    };
    const offsetConnection = (c, x, y) => ({
      ...c,
      points: c.points.map((p) => ({ x: p.x + x, y: p.y + y })),
      ...(c.label
        ? { label: { ...c.label, x: c.label.x + x, y: c.label.y + y } }
        : {}),
    });
    const resultShapes = [];
    for (const s of localShapes) {
      resultShapes.push(offsetShape(s, originX, originY));
      if (s.nested) {
        resultShapes.push(
          ...s.nested.shapes.map((n) =>
            offsetShape(n, originX + s.x, originY + s.y),
          ),
        );
        localConnections.push(
          ...s.nested.connections.map((c) => offsetConnection(c, s.x, s.y)),
        );
      }
    }
    resultShapes.push(
      ...[...laneBounds.values()].map((s) => ({
        ...s,
        x: originX + s.x,
        y: originY + s.y,
        width: width - s.x,
      })),
    );
    return {
      width,
      height,
      shapes: resultShapes,
      connections: localConnections.map((c) =>
        offsetConnection(c, originX, originY),
      ),
    };
  }
  const c = collaboration(definitions);
  let y = 60;
  const seen = new Set();
  for (const pool of c?.participants || []) {
    let result;
    if (pool.processRef) {
      seen.add(pool.processRef);
      result = scopeLayout(pool.processRef, 60, y, true);
    } else result = { width: 660, height: 180, shapes: [], connections: [] };
    const requiredHeight = snap(
      Math.ceil((pool.name || "").length / 2) * 7 + 40,
    );
    if (requiredHeight > result.height) {
      const previousBottom = y + result.height;
      for (const s of result.shapes)
        if (is(s.element, "Lane") && s.y + s.height === previousBottom)
          s.height += requiredHeight - result.height;
      result.height = requiredHeight;
    }
    shapes.push(
      { element: pool, x: 60, y, width: result.width, height: result.height },
      ...result.shapes,
    );
    connections.push(...result.connections);
    y += result.height + 120;
  }
  for (const process of processes(definitions))
    if (!seen.has(process)) {
      const result = scopeLayout(process, 60, y);
      shapes.push(...result.shapes);
      connections.push(...result.connections);
      y += result.height + 120;
    }
  const allObstacles = shapes.filter(
    (s) =>
      !is(s.element, "Participant") &&
      !is(s.element, "Lane") &&
      !is(s.element, "SubProcess"),
  );
  if (c?.messageFlows?.length) {
    const right = Math.max(...shapes.map((s) => s.x + s.width)) + 300;
    const shapeFor = (element) => shapes.find((s) => s.element === element);
    const messageEdges = c.messageFlows.map((e) => ({
      source: shapeFor(e.sourceRef),
      target: shapeFor(e.targetRef),
    }));
    if (messageEdges.some((e) => !e.source || !e.target))
      throw new Error(
        "A message flow has an unresolved participant or element.",
      );
    const existingRoutes = connections.map((e) => ({
      source: shapeFor(e.element.sourceRef),
      target: shapeFor(e.element.targetRef),
      points: e.points,
    }));
    const route = makeRouter(
      allObstacles,
      { x: 10, y: 10, width: right, height: y },
      messageEdges,
      existingRoutes,
    );
    for (const edge of c.messageFlows) {
      const source = shapes.find((s) => s.element === edge.sourceRef),
        target = shapes.find((s) => s.element === edge.targetRef);
      if (!source || !target)
        throw new Error(
          "A message flow has an unresolved participant or element.",
        );
      const points = route(source, target);
      const r = { element: edge, points };
      if (edge.name) {
        const p = points[Math.floor(points.length / 2)];
        r.label = { x: p.x + 10, y: p.y - 30, width: 100, height: 30 };
      }
      connections.push(r);
    }
  }
  const plane = moddle.create("bpmndi:BPMNPlane", {
    id: "Plane_Studio",
    bpmnElement: c || processes(definitions)[0],
    planeElement: [],
  });
  const shapeDI = shapes.toSorted((a, b) => {
    const order = (s) =>
      is(s.element, "Participant")
        ? 0
        : is(s.element, "Lane")
          ? 1
          : is(s.element, "SubProcess")
            ? 2
            : 3;
    return order(a) - order(b);
  });
  for (const s of shapeDI) {
    const di = moddle.create("bpmndi:BPMNShape", {
      id: `DI_${s.element.id}`,
      bpmnElement: s.element,
      bounds: moddle.create("dc:Bounds", {
        x: s.x,
        y: s.y,
        width: s.width,
        height: s.height,
      }),
    });
    if (is(s.element, "Participant") || is(s.element, "Lane"))
      di.isHorizontal = true;
    if (is(s.element, "SubProcess"))
      di.isExpanded = Boolean(s.element.flowElements?.length);
    if (is(s.element, "ExclusiveGateway")) di.isMarkerVisible = true;
    const old = oldShapes.get(s.element.id);
    if (old?.isMessageVisible) di.isMessageVisible = true;
    if (s.label) di.label = labelDI(s.label);
    plane.planeElement.push(di);
  }
  for (const e of connections) {
    const di = moddle.create("bpmndi:BPMNEdge", {
      id: `DI_${e.element.id}`,
      bpmnElement: e.element,
      waypoint: e.points.map((p) => moddle.create("dc:Point", p)),
    });
    if (e.label) di.label = labelDI(e.label);
    plane.planeElement.push(di);
  }
  definitions.diagrams = [
    moddle.create("bpmndi:BPMNDiagram", { id: "Diagram_Studio", plane }),
  ];
  return { shapes, connections, labels };
}
function isDIShape(e) {
  return e.$type === "bpmndi:BPMNShape";
}
function labelDI(r) {
  return moddle.create("bpmndi:BPMNLabel", {
    bounds: moddle.create("dc:Bounds", {
      x: r.x,
      y: r.y,
      width: r.width,
      height: r.height,
    }),
  });
}
