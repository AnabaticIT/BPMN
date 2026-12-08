import {
  inGroup,
  allLanes,
  collaboration,
  create,
  is,
  moddle,
  processes,
  walk,
} from "./model";
import { dimensions, labelDimensions, profile } from "./rules";
import { compact, intersects, makeRouter } from "./router";
import { place } from "./placement";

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
  // Other tools record group membership only geometrically. On import, the
  // steps drawn inside a group become its members.
  for (const group of walk(definitions).filter((e) => is(e, "Group"))) {
    if (!group.categoryValueRef) {
      const category = create("Category", { name: "Groups" }, definitions);
      const value = create("CategoryValue", { value: "" }, category);
      category.get("categoryValue").push(value);
      definitions.rootElements.push(category);
      group.categoryValueRef = value;
    }
    const value = group.categoryValueRef;
    const frame = oldShapes.get(group.id)?.bounds;
    if (!frame || walk(definitions).some((e) => inGroup(e, value))) continue;
    for (const node of group.$parent.flowElements || []) {
      const b = oldShapes.get(node.id)?.bounds;
      if (
        b &&
        is(node, "FlowNode") &&
        b.x >= frame.x &&
        b.y >= frame.y &&
        b.x + b.width <= frame.x + frame.width &&
        b.y + b.height <= frame.y + frame.height
      )
        node.get("categoryValueRef").push(value);
    }
  }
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
      ...(scope.artifacts || []).filter((e) => is(e, "TextAnnotation")),
    ].filter((e) => !is(e, "BoundaryEvent"));
    const groups = (scope.artifacts || []).filter((e) => is(e, "Group"));
    if (nodes.length > 250)
      throw new Error(
        "Use subprocesses to keep each process scope under 250 elements.",
      );
    const boundaries = (scope.flowElements || []).filter((e) =>
      is(e, "BoundaryEvent"),
    );
    // Data associations live inside their activity or event. A view with
    // explicit ends lets them be placed and routed like other connections.
    const inScope = new Set(scope.flowElements || []);
    const dataEdges = (scope.flowElements || []).flatMap((owner) =>
      [
        ...(owner.dataInputAssociations || []),
        ...(owner.dataInputAssociation || []),
        ...(owner.dataOutputAssociations || []),
        ...(owner.dataOutputAssociation || []),
      ]
        .map((a) => {
          const input = is(a, "DataInputAssociation");
          const source = input ? a.sourceRef?.[0] : owner,
            target = input ? owner : a.targetRef;
          return inScope.has(source) && inScope.has(target)
            ? Object.create(a, {
                sourceRef: { value: source },
                targetRef: { value: target },
                __real: { value: a },
              })
            : null;
        })
        .filter(Boolean),
    );
    const edges = [
      ...(scope.flowElements || []).filter((e) => is(e, "SequenceFlow")),
      ...(scope.artifacts || []).filter((e) => is(e, "Association")),
      ...dataEdges,
    ];
    const sizes = new Map();
    for (const node of nodes) {
      if (!profile(node))
        throw new Error(
          `Automatic layout does not yet support ${node.$type}. The original file has not been replaced.`,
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
      localLabels = [];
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
    const contentTop = is(scope, "SubProcess") ? 40 : 0;
    const placed = place({
      nodes,
      edges,
      boundaries,
      rows,
      inLane: (n, lane) =>
        lane ? inLane(n, lane) : !leaves.some((l) => inLane(n, l)),
      sizes,
      labelSize: (e, connection = false) =>
        connection
          ? labelDimensions(e.name, true)
          : externalLabel(e)
            ? labelDimensions(e.name)
            : [0, 0],
      left: leftPadding,
      top: contentTop + (leaves.length ? 0 : 20),
      density,
      laneMinHeight: (lane) =>
        lane?.name ? snap(Math.ceil(lane.name.length / 2) * 7 + 40) : 0,
    });
    const { returns, primary } = placed;
    localShapes.push(...placed.shapes);
    const laneBounds = new Map();
    for (const b of placed.laneBounds)
      if (b.lane)
        laneBounds.set(b.lane.id, {
          element: b.lane,
          x: 30 + laneDepth(b.lane) * 30,
          y: b.y,
          height: b.height,
        });
    const extent = (s) => {
      const labelWidth = externalLabel(s.element)
        ? labelDimensions(s.element.name)[0]
        : 0;
      const half = Math.max(s.width, labelWidth) / 2;
      return {
        left: half,
        right:
          (is(s.element, "Gateway") ? s.width / 2 : half) +
          (boundaries.some((b) => b.attachedToRef === s.element) ? 160 : 0),
      };
    };
    const width = snap(
      Math.max(
        660,
        ...localShapes.map((r) => r.x + r.width / 2 + extent(r).right + 60),
      ),
    );
    const height = snap(placed.height + (leaves.length ? 0 : 30));
    // The bottom lane reaches the rounded scope edge, leaving no strip of
    // pool below the last lane.
    for (const b of laneBounds.values())
      if (b.y + b.height === placed.height) b.height = height - b.y;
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
    // An event whose flow runs straight down to a step in its column keeps
    // that line clear: its label moves to the lower left, like a gateway's.
    const centerX = (r) => r.x + r.width / 2;
    const verticalBelow = (r) =>
      [...(r.element.outgoing || []), ...(r.element.incoming || [])].some(
        (e) => {
          const other = localShapes.find(
            (s) =>
              s !== r &&
              (s.element === e.targetRef || s.element === e.sourceRef),
          );
          return other && centerX(other) === centerX(r) && other.y > r.y;
        },
      );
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
        const siblings = host
          ? boundaries.filter((b) => b.attachedToRef === host.element).length
          : 0;
        // A boundary label sits beside its event, clear of the bottom outlet.
        // A gateway label sits to the lower left, clear of the incoming line
        // and of the top and bottom faces that branches use. Other labels
        // are centered below.
        const cx = r.x + r.width / 2;
        const [lx, ly] = host
          ? [
              boundaryIndex === siblings - 1 ? r.x + 40 : r.x - width,
              host.y + host.height + 22,
            ]
          : is(r.element, "Gateway") || verticalBelow(r)
            ? [cx - width - 20, r.y + r.height / 2 + 20]
            : [cx - width / 2, r.y + r.height + 10];
        const label = {
          x: lx,
          y: ly,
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
          (source.y + source.height / 2 === target.y + target.height / 2 ||
            (!returns.has(e.id) &&
              source.x + source.width / 2 === target.x + target.width / 2)) &&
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
    // A line that comes down (or up) beside a step and turns into its side
    // drops in the middle of the gap before that step, not hard against it.
    const segBox = (a, b) => ({
      x: Math.min(a.x, b.x),
      y: Math.min(a.y, b.y),
      width: Math.abs(a.x - b.x),
      height: Math.abs(a.y - b.y),
    });
    const overlapsLine = (box, own) =>
      localConnections.some(
        (c) =>
          c !== own &&
          c.element.targetRef !== own.element.targetRef &&
          c.points.some((p, i) => {
            if (!i) return false;
            const q = c.points[i - 1],
              other = segBox(q, p);
            const vertical = box.width === 0;
            if (vertical !== (other.width === 0)) return false;
            return vertical
              ? other.x === box.x &&
                  other.y < box.y + box.height &&
                  other.y + other.height > box.y
              : other.y === box.y &&
                  other.x < box.x + box.width &&
                  other.x + other.width > box.x;
          }),
      );
    for (const r of localConnections) {
      const pts = r.points,
        n = pts.length;
      if (n < 4) continue;
      const target = byId.get(r.element.targetRef?.id);
      const [a, b, c] = [pts[n - 3], pts[n - 2], pts[n - 1]];
      if (a.x !== b.x || b.y !== c.y || !target) continue;
      const fromLeft = c.x === target.x;
      if (!fromLeft && c.x !== target.x + target.width) continue;
      const span = segBox(a, b);
      // The nearest shape on the approach side whose rows the drop passes.
      const blockers = localShapes.filter(
        (s) =>
          s !== target &&
          s.y < span.y + span.height &&
          s.y + s.height > span.y &&
          (fromLeft ? s.x + s.width <= c.x : s.x >= c.x),
      );
      if (!blockers.length) continue;
      const edge = fromLeft
        ? Math.max(...blockers.map((s) => s.x + s.width))
        : Math.min(...blockers.map((s) => s.x));
      const mid = Math.round((edge + c.x) / 2 / 10) * 10;
      if (mid === b.x || (fromLeft ? mid <= edge : mid >= edge)) continue;
      const moved = pts.map((p) => ({ ...p }));
      moved[n - 3].x = mid;
      moved[n - 2].x = mid;
      const pts2 = compact(moved);
      const clear = pts2.every((p, i) => {
        if (!i) return true;
        const box = segBox(pts2[i - 1], p);
        return (
          ![...localShapes, ...localLabels].some(
            (s) =>
              s !== target &&
              s.element !== r.element.sourceRef &&
              intersects(box, s),
          ) && !overlapsLine(box, r)
        );
      });
      if (clear) r.points = pts2;
    }
    // Place labels after every line is known, including later-routed returns.
    // Text must not be laid over another connector or a subprocess title.
    for (const r of localConnections) {
      const edge = r.element,
        points = r.points;
      if (edge.name) {
        const [lw, lh] = labelDimensions(edge.name, true);
        // Candidates sit beside the line, nearest the source first, so a
        // branch label reads next to the gateway it leaves.
        const candidates = [];
        let along = 0;
        for (let i = 1; i < points.length; i++) {
          const a = points[i - 1],
            b = points[i];
          const length = Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
          const horizontal = a.y === b.y;
          for (let d = 0; d <= length; d += 10) {
            const t = length ? d / length : 0;
            const px = a.x + (b.x - a.x) * t,
              py = a.y + (b.y - a.y) * t;
            const spots = horizontal
              ? [-6 - lh, 6, -26 - lh, 26, -46 - lh, 46].flatMap((dy) =>
                  [5, -lw / 2, -lw - 5].map((dx) => [px + dx, py + dy, dy]),
                )
              : [8, -8 - lw, 28, -28 - lw, 48, -48 - lw].flatMap((dx) =>
                  [5, -lh / 2, -lh - 5, -lh - 25].map((dy) => [
                    px + dx,
                    py + dy,
                    dx,
                  ]),
                );
            for (const [lx, ly, offset] of spots)
              candidates.push({
                label: {
                  element: edge,
                  x: Math.round(lx / 10) * 10,
                  y: Math.round(ly / 10) * 10,
                  width: lw,
                  height: lh,
                },
                at: along + d,
                distance: along + d + Math.abs(offset),
              });
          }
          along += length;
        }
        const conflicts = (label) => {
          if (
            label.x < 75 ||
            label.y < contentTop + 10 ||
            label.x + label.width > width ||
            label.y + label.height > height
          )
            return Infinity;
          let n = 0;
          if (
            separators.some(
              (s) => s.y >= label.y - 5 && s.y <= label.y + label.height + 5,
            )
          )
            n += 1;
          n +=
            [...localShapes, ...localLabels].filter((o) =>
              intersects(label, o, 5),
            ).length * 4;
          for (const connection of localConnections)
            if (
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
              })
            )
              n += 2;
          return n;
        };
        let best,
          bestCost = Infinity,
          bestScore = Infinity;
        for (const { label, at, distance } of candidates) {
          if (at > bestScore) break;
          const cost = conflicts(label);
          const score = cost * 1000 + distance;
          if (score < bestScore) {
            best = label;
            bestCost = cost;
            bestScore = score;
          }
        }
        if (bestCost && density < 3) {
          const error = new Error("A connection label needs more space.");
          error.code = "LAYOUT_SPACE";
          throw error;
        }
        // At the widest spacing a label never blocks an edit; it takes the
        // least obstructed spot.
        if (best) {
          r.label = best;
          localLabels.push(best);
        }
      }
    }
    // A group frames its members once everything else is placed. Groups are
    // visual only, so lines may pass through them.
    for (const group of groups) {
      const value = group.categoryValueRef;
      const members = localShapes.filter(
        (r) =>
          value &&
          (inGroup(r.element, value) ||
            inGroup(r.element.attachedToRef, value)),
      );
      const boxes = members.flatMap((r) => [r, ...(r.label ? [r.label] : [])]);
      const name = value?.value || "";
      const [lw, lh] = name ? labelDimensions(name, true) : [0, 0];
      const frame = boxes.length
        ? {
            x: Math.min(...boxes.map((b) => b.x)) - 20,
            y: Math.min(...boxes.map((b) => b.y)) - 20 - lh,
            right: Math.max(...boxes.map((b) => b.x + b.width)) + 20,
            bottom: Math.max(...boxes.map((b) => b.y + b.height)) + 20,
          }
        : {
            x: leftPadding,
            y: contentTop + 10,
            right: leftPadding + 160,
            bottom: contentTop + 90,
          };
      const shape = {
        element: group,
        x: Math.round(frame.x / 10) * 10,
        y: Math.round(frame.y / 10) * 10,
        width: Math.round((frame.right - frame.x) / 10) * 10,
        height: Math.round((frame.bottom - frame.y) / 10) * 10,
      };
      if (name)
        shape.label = {
          x: shape.x + 10,
          y: shape.y + 5,
          width: lw,
          height: lh,
        };
      localShapes.push(shape);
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
  const pools = [];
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
    const shape = {
      element: pool,
      x: 60,
      y,
      width: result.width,
      height: result.height,
    };
    pools.push({ shape, result });
    shapes.push(shape, ...result.shapes);
    connections.push(...result.connections);
    y += result.height + 100;
  }
  // Pools in one collaboration share a width, with their lanes stretched.
  const poolWidth = Math.max(0, ...pools.map((p) => p.shape.width));
  const owner = (lane) => {
    let e = lane.$parent;
    while (is(e, "LaneSet") || is(e, "Lane")) e = e.$parent;
    return e;
  };
  for (const { shape, result } of pools) {
    const extra = poolWidth - shape.width;
    if (!extra) continue;
    shape.width = poolWidth;
    for (const s of result.shapes)
      if (
        is(s.element, "Lane") &&
        owner(s.element) === shape.element.processRef
      )
        s.width += extra;
  }
  for (const process of processes(definitions))
    if (!seen.has(process)) {
      const result = scopeLayout(process, 60, y);
      shapes.push(...result.shapes);
      connections.push(...result.connections);
      y += result.height + 100;
    }
  const allObstacles = shapes.filter(
    (s) =>
      !is(s.element, "Participant") &&
      !is(s.element, "Lane") &&
      !is(s.element, "SubProcess") &&
      !is(s.element, "Group"),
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
        const [lw, lh] = labelDimensions(edge.name, true);
        const taken = [
          ...allObstacles,
          ...allObstacles.filter((o) => o.label).map((o) => o.label),
          ...connections.filter((o) => o.label).map((o) => o.label),
        ];
        const crosses = (label) =>
          connections.concat([r]).some((o) =>
            o.points.slice(1).some((b, i) =>
              intersects(
                label,
                {
                  x: Math.min(o.points[i].x, b.x),
                  y: Math.min(o.points[i].y, b.y),
                  width: Math.abs(o.points[i].x - b.x),
                  height: Math.abs(o.points[i].y - b.y),
                },
                3,
              ),
            ),
          );
        let best,
          bestCost = Infinity;
        const segments = points
          .slice(1)
          .map((b, i) => [points[i], b])
          .toSorted(
            ([a, b], [c, d]) =>
              Math.abs(d.x - c.x) +
              Math.abs(d.y - c.y) -
              Math.abs(b.x - a.x) -
              Math.abs(b.y - a.y),
          );
        for (const [a, b] of segments)
          for (const t of [0.5, 0.3, 0.7])
            for (const [dx, dy] of a.x === b.x
              ? [
                  [8, -lh / 2],
                  [-8 - lw, -lh / 2],
                  [8, 10],
                  [-8 - lw, 10],
                ]
              : [
                  [-lw / 2, -lh - 8],
                  [-lw / 2, 8],
                ]) {
              const label = {
                x: Math.round((a.x + (b.x - a.x) * t + dx) / 10) * 10,
                y: Math.round((a.y + (b.y - a.y) * t + dy) / 10) * 10,
                width: lw,
                height: lh,
              };
              const cost =
                taken.filter((o) => intersects(label, o, 5)).length * 4 +
                (crosses(label) ? 2 : 0);
              if (cost < bestCost) {
                best = label;
                bestCost = cost;
              }
            }
        r.label = best;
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
      bpmnElement: e.element.__real || e.element,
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
