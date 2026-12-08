// Lane-aware layered placement for one process scope.
//
// 1. A depth-first walk from the start events classifies back edges (loops).
// 2. Forward sequence flows define ranks (longest path from the starts).
// 3. Each lane is split into tracks. A rank sweep gives every node the track
//    nearest to the one its predecessor suggests, keeping the primary route
//    on one line and stacking branches beside their split.
// 4. Horizontal positions are the smallest that satisfy ordering constraints:
//    a node starts after its predecessors and after the previous node on its
//    track. Lanes and tracks therefore compact independently.
// 5. Track heights derive from the bodies, labels and boundary events they
//    hold, so empty bands are not reserved.
import { is } from "./model";
import { primaryPath } from "./spine";
import { returnChainEdges } from "./ranking";

const grid = (n) => Math.round(n / 10) * 10;
const up = (n) => Math.ceil(n / 10) * 10;

export function backEdges(nodes, edges, hostOf) {
  const ids = new Set(nodes.map((n) => n.id));
  const flows = edges.filter(
    (e) =>
      is(e, "SequenceFlow") &&
      ids.has(hostOf(e.sourceRef)?.id) &&
      ids.has(e.targetRef?.id),
  );
  const out = new Map(nodes.map((n) => [n.id, []]));
  for (const f of flows) out.get(hostOf(f.sourceRef).id).push(f);
  // Default and unconditioned flows are walked first so they become the trunk.
  for (const list of out.values())
    list.sort(
      (a, b) =>
        Number(a.sourceRef.default !== a) - Number(b.sourceRef.default !== b) ||
        Number(is(a.sourceRef, "BoundaryEvent")) -
          Number(is(b.sourceRef, "BoundaryEvent")),
    );
  const state = new Map(),
    back = new Set();
  const visit = (root) => {
    // Iterative DFS keeps very long processes from exhausting the stack.
    const stack = [[root, 0]];
    state.set(root.id, 1);
    while (stack.length) {
      const top = stack.at(-1);
      const list = out.get(top[0].id);
      if (top[1] >= list.length) {
        state.set(top[0].id, 2);
        stack.pop();
        continue;
      }
      const f = list[top[1]++],
        t = f.targetRef;
      const s = state.get(t.id);
      if (s === 1) back.add(f.id);
      else if (!s) {
        state.set(t.id, 1);
        stack.push([t, 0]);
      }
    }
  };
  const incoming = new Set(flows.map((f) => f.targetRef.id));
  const order = [
    ...nodes.filter((n) => is(n, "StartEvent")),
    ...nodes.filter((n) => !incoming.has(n.id)),
    ...nodes,
  ];
  for (const n of order) if (!state.has(n.id)) visit(n);
  return back;
}

export function place({
  nodes: allNodes,
  edges: givenEdges,
  boundaries,
  rows,
  inLane,
  sizes,
  labelSize,
  left,
  top,
  density,
  laneMinHeight,
}) {
  const hostOf = (e) => (is(e, "BoundaryEvent") ? e.attachedToRef : e);
  // A compensation handler hangs off its boundary event through an
  // association; for placement it behaves like an exception path.
  const edges = [
    ...givenEdges,
    ...givenEdges
      .filter(
        (e) =>
          is(e, "Association") &&
          is(e.sourceRef, "BoundaryEvent") &&
          e.targetRef?.isForCompensation,
      )
      .map((e) =>
        Object.create(e, {
          $type: { value: "bpmn:SequenceFlow" },
          $instanceOf: {
            value: (t) => t === "bpmn:SequenceFlow" || t === "bpmn:FlowElement",
          },
          name: { value: undefined },
        }),
      ),
  ];
  // A simple return chain (split -> steps -> earlier step) is placed after
  // everything else, right to left, ending under or over the step it
  // revisits so the final return is one straight vertical line.
  const chainEdges = returnChainEdges(
    allNodes.filter((n) => is(n, "FlowNode")),
    edges.filter(
      (e) => is(e, "SequenceFlow") && !is(e.sourceRef, "BoundaryEvent"),
    ),
  );
  const chain = new Set(
    allNodes.filter((n) => {
      const incident = edges.filter(
        (e) =>
          is(e, "SequenceFlow") &&
          (hostOf(e.sourceRef) === n || e.targetRef === n),
      );
      return (
        incident.length &&
        incident.every((e) => chainEdges.has(e.id)) &&
        !boundaries.some((b) => b.attachedToRef === n)
      );
    }),
  );
  const nodes = allNodes.filter((n) => !chain.has(n));
  const flowNodes = nodes.filter((n) => is(n, "FlowNode"));
  const artifacts = nodes.filter((n) => !is(n, "FlowNode"));
  const returns = backEdges(
    flowNodes,
    edges.filter((e) => !chainEdges.has(e.id)),
    hostOf,
  );
  for (const id of chainEdges) returns.add(id);
  const returnTargets = new Set(
    edges.filter((e) => returns.has(e.id)).map((e) => e.targetRef),
  );
  const ids = new Set(flowNodes.map((n) => n.id));
  const forward = edges.filter(
    (e) =>
      is(e, "SequenceFlow") &&
      !returns.has(e.id) &&
      ids.has(hostOf(e.sourceRef)?.id) &&
      ids.has(e.targetRef?.id) &&
      hostOf(e.sourceRef) !== e.targetRef,
  );
  const preds = new Map(flowNodes.map((n) => [n, []])),
    succs = new Map(flowNodes.map((n) => [n, []]));
  for (const e of forward) {
    preds.get(e.targetRef).push(e);
    succs.get(hostOf(e.sourceRef)).push(e);
  }
  // Longest-path ranks in topological order.
  const rank = new Map();
  const indeg = new Map(flowNodes.map((n) => [n, preds.get(n).length]));
  const queue = flowNodes.filter((n) => !indeg.get(n));
  const topo = [];
  while (queue.length) {
    const n = queue.shift();
    topo.push(n);
    rank.set(
      n,
      Math.max(
        0,
        ...preds.get(n).map((e) => rank.get(hostOf(e.sourceRef)) + 1),
      ),
    );
    for (const e of succs.get(n)) {
      indeg.set(e.targetRef, indeg.get(e.targetRef) - 1);
      if (!indeg.get(e.targetRef)) queue.push(e.targetRef);
    }
  }
  for (const n of flowNodes) if (!rank.has(n)) rank.set(n, 0);
  // Sources other than start events sit just before their first successor.
  for (const n of topo.toReversed())
    if (!preds.get(n).length && !is(n, "StartEvent") && succs.get(n).length)
      rank.set(
        n,
        Math.min(...succs.get(n).map((e) => rank.get(e.targetRef))) - 1,
      );
  const anchorOf = new Map();
  for (const a of artifacts) {
    const link = edges.find(
      (e) =>
        !is(e, "SequenceFlow") &&
        ((e.sourceRef === a && ids.has(e.targetRef?.id)) ||
          (e.targetRef === a && ids.has(e.sourceRef?.id))),
    );
    const anchor =
      link && (link.sourceRef === a ? link.targetRef : link.sourceRef);
    anchorOf.set(a, anchor ? hostOf(anchor) : null);
    rank.set(a, anchor ? rank.get(hostOf(anchor)) : 0);
  }
  const primary = primaryPath(
    flowNodes,
    forward.filter((e) => !is(e.sourceRef, "BoundaryEvent")),
    new Set(),
    (n) => rank.get(n),
  );
  const laneOfNode = new Map();
  rows.forEach((lane, index) => {
    for (const n of allNodes)
      if (!laneOfNode.has(n) && (lane ? inLane(n, lane) : true))
        laneOfNode.set(n, index);
  });
  for (const a of artifacts) {
    const anchor = anchorOf.get(a);
    if (anchor && laneOfNode.has(anchor))
      laneOfNode.set(a, laneOfNode.get(anchor));
  }
  // A named gateway's label sits to its lower left, so its top and bottom
  // faces stay free for branches. Other external labels are centered.
  const sideLabel = (n) => is(n, "Gateway") && labelSize(n)[0] > 0;
  const extentLeft = (n) => {
    const w = sizes.get(n.id)[0],
      lw = labelSize(n)[0];
    return sideLabel(n)
      ? Math.max(0, lw + 20 - w / 2)
      : Math.max(0, (lw - w) / 2);
  };
  const extentRight = (n) =>
    sideLabel(n) ? 0 : Math.max(0, (labelSize(n)[0] - sizes.get(n.id)[0]) / 2);
  const widthOf = (n) => sizes.get(n.id)[0] + extentLeft(n) + extentRight(n);
  // Horizontal spacing rules shared by the sweep and the final solve.
  const gap = 70 + density * 40;
  const boundaryRight = (host, source) => {
    const i = boundaries
      .filter((b) => b.attachedToRef === host)
      .indexOf(source);
    return 20 + i * 60 + 40;
  };
  const edgeOffset = (e) => {
    const u = hostOf(e.sourceRef),
      v = e.targetRef;
    const labelRoom = e.name ? labelSize(e, true)[0] + 40 : 0;
    const from = is(e.sourceRef, "BoundaryEvent")
      ? boundaryRight(u, e.sourceRef) + 30
      : sizes.get(u.id)[0] + Math.max(gap, labelRoom) + extentRight(u);
    return from + extentLeft(v);
  };
  const trackGap = (u, v) =>
    sizes.get(u.id)[0] + extentRight(u) + gap / 2 + 10 + extentLeft(v);
  // Branch keys: the path of sibling positions from a start event in a
  // depth-first walk. Ordering rows by key nests each split's branches
  // directly beneath it, inside the branches of any enclosing split.
  const lineOut = (n) =>
    succs
      .get(n)
      .toSorted(
        (a, b) =>
          Number(is(a.sourceRef, "BoundaryEvent")) -
            Number(is(b.sourceRef, "BoundaryEvent")) ||
          Number(primary.edges.has(b.id)) - Number(primary.edges.has(a.id)),
      );
  const key = new Map();
  const roots = [
    ...flowNodes.filter((n) => is(n, "StartEvent") && !preds.get(n).length),
    ...flowNodes.filter((n) => !preds.get(n).length),
    ...flowNodes,
  ];
  let rootIndex = 0;
  for (const root of roots) {
    if (key.has(root)) continue;
    key.set(root, [rootIndex++]);
    const stack = [root];
    while (stack.length) {
      const u = stack.pop();
      const out = [];
      lineOut(u).forEach((e, j) => {
        if (key.has(e.targetRef)) return;
        // An exception path sits directly beneath its activity's row, above
        // the branches that follow the activity.
        key.set(
          e.targetRef,
          is(e.sourceRef, "BoundaryEvent")
            ? [...key.get(u), ...Array(64).fill(0), 0.5 + j / 1000]
            : [...key.get(u), j],
        );
        out.push(e);
      });
      for (const e of out.toReversed()) stack.push(e.targetRef);
    }
  }
  const compareKeys = (a, b) => {
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
      const d = (a[i] || 0) - (b[i] || 0);
      if (d) return d;
    }
    return 0;
  };
  const sameRow = (a, b) => !compareKeys(key.get(a), key.get(b));
  // First horizontal positions from the flow alone.
  const x = new Map();
  const order = nodes.toSorted(
    (a, b) =>
      rank.get(a) - rank.get(b) ||
      Number(is(b, "FlowNode")) - Number(is(a, "FlowNode")) ||
      nodes.indexOf(a) - nodes.indexOf(b),
  );
  const flowX = () => {
    for (const n of order) {
      let at = left + extentLeft(n);
      if (is(n, "FlowNode"))
        for (const e of preds.get(n))
          at = Math.max(at, x.get(hostOf(e.sourceRef)) + edgeOffset(e));
      else if (anchorOf.get(n))
        at = Math.max(
          at,
          x.get(anchorOf.get(n)) +
            (sizes.get(anchorOf.get(n).id)[0] - sizes.get(n.id)[0]) / 2,
        );
      x.set(n, grid(at));
    }
  };
  const track = new Map();
  const assignTracks = () => {
    track.clear();
    const span = (n) => {
      const start = x.get(n) - extentLeft(n) - gap / 2;
      let end = x.get(n) + widthOf(n) - extentLeft(n) + gap / 2;
      // The line to a successor on the same row stays clear.
      if (is(n, "FlowNode"))
        for (const e of lineOut(n))
          if (
            laneOfNode.get(e.targetRef) === laneOfNode.get(n) &&
            !is(e.sourceRef, "BoundaryEvent") &&
            sameRow(n, e.targetRef)
          )
            end = Math.max(end, x.get(e.targetRef));
      return [start, end];
    };
    const overlap = (a, b) => {
      const [a0, a1] = span(a),
        [b0, b1] = span(b);
      return a0 < b1 && b0 < a1;
    };
    for (let lane = 0; lane < rows.length; lane++) {
      const members = flowNodes
        .filter((n) => laneOfNode.get(n) === lane)
        .toSorted(
          (a, b) =>
            compareKeys(key.get(a), key.get(b)) ||
            x.get(a) - x.get(b) ||
            order.indexOf(a) - order.indexOf(b),
        );
      const placed = [];
      for (const n of members) {
        // A predecessor's span reaches its successor on purpose; that
        // successor is the one node allowed inside it.
        const near = placed.filter(
          (m) =>
            overlap(m, n) &&
            !(
              sameRow(m, n) &&
              lineOut(m).some((e) => e.targetRef === n) &&
              x.get(m) < x.get(n)
            ),
        );
        const above = near.filter(
          (m) => compareKeys(key.get(m), key.get(n)) < 0,
        );
        let t = Math.max(0, ...above.map((m) => track.get(m) + 1));
        // A node continuing an earlier row shares it when nothing else on
        // that row is in the way.
        const pred = preds
          .get(n)
          .map((e) => hostOf(e.sourceRef))
          .find((p) => laneOfNode.get(p) === lane && sameRow(p, n));
        if (
          pred &&
          track.has(pred) &&
          !near.some((m) => track.get(m) === track.get(pred))
        )
          t = Math.max(t, track.get(pred));
        while (near.some((m) => track.get(m) === t)) t++;
        track.set(n, t);
        placed.push(n);
      }
      // Artifacts go above their anchor where there is room.
      for (const n of nodes.filter(
        (n) => !is(n, "FlowNode") && laneOfNode.get(n) === lane,
      )) {
        const anchor = anchorOf.get(n);
        // A return path arrives at its target from above or below; keep
        // the artifact on the other side of a target that has one.
        const below = anchor && returnTargets.has(anchor);
        const step = below ? 1 : -1;
        let t = anchor && track.has(anchor) ? track.get(anchor) + step : -1;
        const near = placed.filter((m) => overlap(m, n));
        while (near.some((m) => track.get(m) === t)) t += step;
        track.set(n, t);
        placed.push(n);
      }
    }
  };
  flowX();
  assignTracks();
  const laneTracks = rows.map((_, lane) =>
    [
      ...new Set(
        nodes
          .filter((n) => laneOfNode.get(n) === lane)
          .map((n) => track.get(n)),
      ),
    ].sort((a, b) => a - b),
  );
  // Horizontal constraints: left(v) >= left(u) + d.
  const constraints = new Map(nodes.map((n) => [n, []]));
  const add = (u, v, d) => constraints.get(v).push([u, d]);
  for (const e of forward) add(hostOf(e.sourceRef), e.targetRef, edgeOffset(e));
  for (let lane = 0; lane < rows.length; lane++)
    for (const t of laneTracks[lane]) {
      const list = nodes
        .filter((n) => laneOfNode.get(n) === lane && track.get(n) === t)
        .sort((a, b) => x.get(a) - x.get(b));
      for (let i = 1; i < list.length; i++)
        add(list[i - 1], list[i], trackGap(list[i - 1], list[i]));
    }
  for (const a of artifacts) {
    const anchor = anchorOf.get(a);
    if (anchor)
      add(anchor, a, (sizes.get(anchor.id)[0] - sizes.get(a.id)[0]) / 2);
  }
  // Longest path over the constraint graph, in sweep order.
  const sweepX = new Map(x);
  const sorted = nodes.toSorted(
    (a, b) =>
      sweepX.get(a) - sweepX.get(b) || order.indexOf(a) - order.indexOf(b),
  );
  const solve = () => {
    for (const n of nodes) x.set(n, left + extentLeft(n));
    for (let pass = 0; pass < 4; pass++) {
      let changed = false;
      for (const v of sorted)
        for (const [u, d] of constraints.get(v)) {
          const want = grid(x.get(u) + d);
          if (want > x.get(v)) {
            x.set(v, want);
            changed = true;
          }
        }
      if (!changed) break;
    }
  };
  solve();
  // A flow between rows needs a vertical channel between its ends. When the
  // rows in between have no gap there, move the target past the obstruction.
  const rowKeys = [];
  rows.forEach((_, lane) =>
    laneTracks[lane].forEach((t) => rowKeys.push(`${lane}:${t}`)),
  );
  const row = (n) => rowKeys.indexOf(`${laneOfNode.get(n)}:${track.get(n)}`);
  const body = (n) => [x.get(n), x.get(n) + sizes.get(n.id)[0]];
  for (let round = 0; round < 6; round++) {
    let moved = false;
    for (const e of forward) {
      const u = hostOf(e.sourceRef),
        v = e.targetRef;
      const ru = row(u),
        rv = row(v);
      if (Math.abs(ru - rv) < 2) continue;
      const [lo, hi] = [Math.min(ru, rv), Math.max(ru, rv)];
      const from = is(e.sourceRef, "BoundaryEvent")
        ? x.get(u) + boundaryRight(u, e.sourceRef) - 20
        : body(u)[1] + 20;
      const to = body(v)[0] - 20;
      const blocking = nodes
        .filter((n) => row(n) > lo && row(n) < hi)
        .map((n) => [
          x.get(n) - extentLeft(n) - 10,
          x.get(n) + widthOf(n) - extentLeft(n) + 10,
        ])
        .filter(([a, b]) => b > from && a < to)
        .sort((a, b) => a[0] - b[0]);
      let cursor = from,
        open = false;
      for (const [a, b] of blocking) {
        if (a - cursor >= 20) {
          open = true;
          break;
        }
        cursor = Math.max(cursor, b);
      }
      if (open || to - cursor >= 20) continue;
      add(u, v, cursor + 30 - x.get(u) + extentLeft(v));
      moved = true;
    }
    if (!moved) break;
    solve();
  }
  // Pull sources (other than starts) right, next to their successor.
  for (const n of flowNodes)
    if (!preds.get(n).length && !is(n, "StartEvent") && succs.get(n).length) {
      const limit = Math.min(
        ...succs
          .get(n)
          .map(
            (e) =>
              x.get(e.targetRef) -
              (sizes.get(n.id)[0] + gap + extentLeft(e.targetRef)),
          ),
      );
      const blockers = nodes.filter(
        (m) =>
          m !== n &&
          laneOfNode.get(m) === laneOfNode.get(n) &&
          track.get(m) === track.get(n) &&
          x.get(m) > x.get(n),
      );
      const room = Math.min(
        limit,
        ...blockers.map((m) => x.get(m) - extentLeft(m) - gap - widthOf(n)),
      );
      if (room > x.get(n)) x.set(n, grid(room));
    }
  // Return chains, right to left from the step they revisit. Each claims
  // the stretch of its row from the split to its last step.
  const corridors = [];
  // Chains revisiting later steps go first, so they take the rows nearest
  // the main line and the longer corridors nest outside them.
  const revisited = (n) =>
    n.outgoing.find((e) => chainEdges.has(e.id) && !chain.has(e.targetRef))
      ?.targetRef;
  for (const last of [...chain]
    .filter((n) =>
      (n.outgoing || []).some(
        (e) => chainEdges.has(e.id) && !chain.has(e.targetRef),
      ),
    )
    .sort((a, b) => (x.get(revisited(b)) ?? 0) - (x.get(revisited(a)) ?? 0))) {
    const target = last.outgoing.find((e) => !chain.has(e.targetRef)).targetRef;
    if (!x.has(target)) continue;
    const run = [last];
    for (let n = last; ;) {
      const before = (n.incoming || []).find(
        (e) =>
          chainEdges.has(e.id) &&
          chain.has(e.sourceRef) &&
          !run.includes(e.sourceRef),
      );
      if (!before) break;
      run.push((n = before.sourceRef));
    }
    const lane = laneOfNode.get(last);
    const at = new Map();
    at.set(
      last,
      grid(
        x.get(target) + sizes.get(target.id)[0] / 2 - sizes.get(last.id)[0] / 2,
      ),
    );
    for (let i = 1; i < run.length; i++) {
      const next = run[i - 1],
        n = run[i];
      at.set(
        n,
        grid(
          at.get(next) +
            sizes.get(next.id)[0] +
            extentRight(next) +
            gap +
            extentLeft(n),
        ),
      );
    }
    const lo = Math.min(...run.map((n) => at.get(n) - extentLeft(n))) - gap / 2;
    let hi =
      Math.max(...run.map((n) => at.get(n) + widthOf(n) - extentLeft(n))) +
      gap / 2;
    // The line into the chain runs along its track from the split, so that
    // stretch of the track must be free as well.
    const first = run.at(-1);
    for (const e of first.incoming || []) {
      const from = hostOf(e.sourceRef);
      if (chainEdges.has(e.id) && x.has(from) && laneOfNode.get(from) === lane)
        hi = Math.max(hi, x.get(from) + sizes.get(from.id)[0] / 2);
    }
    const used = nodes.filter((m) => laneOfNode.get(m) === lane);
    const free = (t) =>
      !used.some(
        (m) =>
          track.get(m) === t &&
          x.get(m) - extentLeft(m) < hi &&
          x.get(m) + widthOf(m) - extentLeft(m) > lo,
      ) &&
      !corridors.some(
        (c) => c.lane === lane && c.track === t && c.lo < hi && c.hi > lo,
      );
    const tracksHere = [...new Set(used.map((m) => track.get(m)))];
    const prefer = laneOfNode.get(target) === lane ? track.get(target) + 1 : 0;
    const options = [...tracksHere, Math.max(-1, ...tracksHere) + 1, prefer]
      .filter((t) => t >= 0)
      .sort((a, b) => Math.abs(a - prefer) - Math.abs(b - prefer) || a - b);
    const t = options.find(free) ?? Math.max(-1, ...tracksHere) + 1;
    corridors.push({ lane, track: t, lo, hi });
    for (const n of run) {
      x.set(n, at.get(n));
      track.set(n, t);
      laneOfNode.set(n, lane);
      nodes.push(n);
    }
  }
  for (const n of chain)
    if (!x.has(n)) {
      // A chain without a placed target falls back to the end of its lane.
      x.set(n, left);
      track.set(n, 0);
      nodes.push(n);
    }
  for (let lane = 0; lane < rows.length; lane++)
    laneTracks[lane] = [
      ...new Set(
        nodes
          .filter((n) => laneOfNode.get(n) === lane)
          .map((n) => track.get(n)),
      ),
    ].sort((a, b) => a - b);
  // Vertical layout: each track is as tall as its content.
  const pad = 30 + density * 20;
  const shapes = [],
    laneBounds = [];
  let y = top;
  // Loops between steps on a lane's first track run above that track, one
  // channel per loop, instead of threading between the rows below.
  const loopRoom = (laneIndex) => {
    const first = laneTracks[laneIndex][0];
    const onTop = (n) =>
      n && laneOfNode.get(n) === laneIndex && track.get(n) === first;
    const between = (a, b) =>
      nodes.some(
        (m) =>
          m !== a &&
          m !== b &&
          onTop(m) &&
          x.get(m) > Math.min(x.get(a), x.get(b)) &&
          x.get(m) < Math.max(x.get(a), x.get(b)),
      );
    // Forward branches that skip steps on the same row also go over the top.
    const loops = givenEdges.filter((e) => {
      const u = hostOf(e.sourceRef),
        v = e.targetRef;
      if (!is(e, "SequenceFlow") || chainEdges.has(e.id)) return false;
      if (!onTop(u) || !onTop(v) || u === v) return false;
      if (returns.has(e.id)) return x.get(v) < x.get(u);
      return is(u, "Gateway") && between(u, v);
    }).length;
    return Math.min(loops, 4) * 20;
  };
  rows.forEach((lane, laneIndex) => {
    const laneTop = y;
    y += loopRoom(laneIndex);
    for (const t of laneTracks[laneIndex]) {
      const members = nodes.filter(
        (n) => laneOfNode.get(n) === laneIndex && track.get(n) === t,
      );
      const body = Math.max(...members.map((n) => sizes.get(n.id)[1]));
      let below = 0;
      for (const n of members) {
        const h = sizes.get(n.id)[1];
        let extra = h / 2;
        const lh = labelSize(n)[1];
        if (lh)
          extra = sideLabel(n) ? Math.max(extra, 20 + lh) : extra + 10 + lh;
        const count = boundaries.filter((b) => b.attachedToRef === n).length;
        if (count) {
          const labels = boundaries
            .filter((b) => b.attachedToRef === n)
            .map((b) => (b.name ? labelSize(b)[1] : 0));
          extra = Math.max(extra, h / 2 + 20 + 10 + Math.max(0, ...labels));
        }
        below = Math.max(below, extra);
      }
      const center = up(y + pad + body / 2);
      for (const n of members) {
        const [width, height, nested] = sizes.get(n.id);
        shapes.push({
          element: n,
          x: x.get(n),
          y: grid(center - height / 2),
          width,
          height,
          nested,
        });
      }
      y = up(center + below + pad);
    }
    if (!laneTracks[laneIndex].length) y += 120;
    y = Math.max(y, laneTop + laneMinHeight(lane));
    laneBounds.push({ lane, y: laneTop, height: y - laneTop });
  });
  return { shapes, laneBounds, height: y, returns, primary };
}
