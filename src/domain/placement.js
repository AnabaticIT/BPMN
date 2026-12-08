// Lane-aware layered placement for one process scope.
//
// 1. A depth-first walk from the start events classifies back edges (loops).
//    Every other flow points forward, so every step sits to the right of the
//    step before it, including rework steps that lead back to earlier ones.
// 2. Forward sequence flows define ranks (longest path from the starts).
// 3. Each lane is a grid of tracks (rows) by ranks (columns). Nodes are put
//    in rank order on the row their predecessor suggests: the main route
//    stays on its row and each other branch takes the nearest free row
//    below its split. A row is free only if the straight line to the node
//    is free too, and that line is reserved so later steps stay off it.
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

export function place(input) {
  let {
    nodes,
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
    rejectedChains = new Set(),
  } = input;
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
  const allNodes = nodes;
  let flowNodes = nodes.filter((n) => is(n, "FlowNode"));
  const artifacts = nodes.filter((n) => !is(n, "FlowNode"));
  const returns = backEdges(flowNodes, edges, hostOf);
  const ids = new Set(flowNodes.map((n) => n.id));
  let forward = edges.filter(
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
  // A rework run (split -> steps -> earlier step) that would end next to
  // its split anyway is laid out right to left, ending under or over the
  // step it revisits, so the return is one short vertical line. Runs that
  // revisit a step far back stay beside their split like any other branch.
  const chainEdges = returnChainEdges(
    flowNodes,
    edges.filter(
      (e) => is(e, "SequenceFlow") && !is(e.sourceRef, "BoundaryEvent"),
    ),
  );
  const chainNodes = flowNodes.filter((n) => {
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
  });
  const chain = new Set();
  for (const last of chainNodes) {
    const back = (last.outgoing || []).find(
      (e) => chainEdges.has(e.id) && !chainNodes.includes(e.targetRef),
    );
    if (!back || !rank.has(back.targetRef) || rejectedChains.has(last))
      continue;
    const run = [last];
    let into;
    for (let n = last; ;) {
      into = (n.incoming || []).find((e) => chainEdges.has(e.id));
      if (!into || !chainNodes.includes(into.sourceRef)) break;
      if (run.includes(into.sourceRef)) break;
      run.push((n = into.sourceRef));
    }
    const split = into && hostOf(into.sourceRef);
    if (!split || !rank.has(split)) continue;
    if (rank.get(split) - (rank.get(back.targetRef) + run.length - 1) > 1)
      continue;
    for (const n of run) chain.add(n);
  }
  for (const id of chainEdges) {
    const e = edges.find((f) => f.id === id);
    if (e && (chain.has(e.targetRef) || chain.has(hostOf(e.sourceRef))))
      returns.add(id);
  }
  if (chain.size) {
    nodes = nodes.filter((n) => !chain.has(n));
    flowNodes = flowNodes.filter((n) => !chain.has(n));
    for (const n of chain) ids.delete(n.id);
    forward = forward.filter((e) => !returns.has(e.id));
    for (const list of [...preds.values(), ...succs.values()])
      for (let i = list.length - 1; i >= 0; i--)
        if (returns.has(list[i].id)) list.splice(i, 1);
  }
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
  // Horizontal spacing between columns.
  const gap = 70 + density * 40;
  const boundaryRight = (host, source) => {
    const i = boundaries
      .filter((b) => b.attachedToRef === host)
      .indexOf(source);
    return 20 + i * 60 + 40;
  };
  // Branch keys: the path of sibling positions from a start event in a
  // depth-first walk. The walk also fixes each node's parent, the step whose
  // row it continues or branches from.
  const lineOut = (n) =>
    succs
      .get(n)
      .toSorted(
        (a, b) =>
          Number(is(a.sourceRef, "BoundaryEvent")) -
            Number(is(b.sourceRef, "BoundaryEvent")) ||
          Number(primary.edges.has(b.id)) - Number(primary.edges.has(a.id)),
      );
  // Each step continues the row of one predecessor, its parent: the
  // predecessor on the main route, else the nearest one. A merge therefore
  // sits beside the last step before it, not far from an early split.
  const parentEdge = new Map();
  for (const v of flowNodes) {
    const options = preds.get(v);
    if (!options.length) continue;
    parentEdge.set(
      v,
      options.find((e) => primary.edges.has(e.id)) ??
        options.toSorted(
          (a, b) =>
            rank.get(hostOf(b.sourceRef)) - rank.get(hostOf(a.sourceRef)) ||
            Number(is(a.sourceRef, "BoundaryEvent")) -
              Number(is(b.sourceRef, "BoundaryEvent")) ||
            forward.indexOf(a) - forward.indexOf(b),
        )[0],
    );
  }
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
      const out = lineOut(u).filter(
        (e) => parentEdge.get(e.targetRef) === e && !key.has(e.targetRef),
      );
      out.forEach((e, j) => key.set(e.targetRef, [...key.get(u), j]));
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
  // Grid of cells per lane: `${track}:${rank}` -> node or reserving flow.
  const cells = rows.map(() => new Map());
  const track = new Map();
  const cell = (lane, t, r) => cells[lane].get(`${t}:${r}`);
  const takenBy = (lane, t, r, owner) => {
    const c = cell(lane, t, r);
    return c !== undefined && c !== owner;
  };
  const isNode = (c) => c !== undefined && !is(c, "SequenceFlow");
  const reserve = (lane, t, from, to, owner) => {
    for (let r = from; r <= to; r++)
      if (!cell(lane, t, r)) cells[lane].set(`${t}:${r}`, owner);
  };
  // Cells a flow from u needs to reach v on track t, straight from the
  // side of u when they share a track, else down or up from u first.
  // The grid column a node occupies: its rank, or its gateway's column
  // for a branch step that sits right under the gateway.
  const column = new Map();
  const col = (n) => column.get(n) ?? rank.get(n);
  const pathFree = (u, v, t, e, vertical = true) => {
    const lane = laneOfNode.get(v),
      ru = col(u),
      rv = rank.get(v);
    for (let r = ru + 1; r < rv; r++) if (takenBy(lane, t, r, e)) return false;
    if (laneOfNode.get(u) !== lane || track.get(u) === t) return true;
    if (isNode(cell(lane, t, ru))) return false;
    if (!vertical) return true;
    const [a, b] = [track.get(u), t].sort((p, q) => p - q);
    for (let s = a + 1; s < b; s++) if (isNode(cell(lane, s, ru))) return false;
    return true;
  };
  // The nearest free track from `from` down; a track whose line would have
  // to pass another step is used only when no other track is free.
  // A step can sit in the column of the step before it, reached by one
  // straight vertical line: the first branch below a gateway in the same
  // lane, or the next step when it is in another lane and the column is
  // clear between them. The rest of its route continues to the right.
  const sitsUnder = (v, u, e, lane, r, t, from) => {
    if (!u || is(e.sourceRef, "BoundaryEvent") || r !== col(u) + 1)
      return false;
    if (
      [...column.keys()].some((n) => hostOf(parentEdge.get(n).sourceRef) === u)
    )
      return false;
    const c = col(u),
      home = laneOfNode.get(u);
    if (home === lane) return is(u, "Gateway") && t > track.get(u);
    if (t !== from) return false;
    const down = home < lane;
    const clear = (l, test) =>
      ![...cells[l].entries()].some(
        ([k, n]) =>
          isNode(n) && +k.split(":")[1] === c && test(+k.split(":")[0]),
      );
    for (let l = Math.min(home, lane) + 1; l < Math.max(home, lane); l++)
      if (!clear(l, () => true)) return false;
    // Return chain steps take their columns later, from the step they
    // revisit; a run that starts in this column, in a lane the line
    // crosses or ends in, would sit on the line.
    if (
      [...chain].some((n) => {
        const back = (n.outgoing || []).find(
          (f) => chainEdges.has(f.id) && !chain.has(f.targetRef),
        );
        return (
          back &&
          (back.targetRef === v || col(back.targetRef) === c) &&
          laneOfNode.get(n) >= Math.min(home, lane) &&
          laneOfNode.get(n) <= Math.max(home, lane)
        );
      })
    )
      return false;
    // A step still to be placed in this column, in a lane the line crosses
    // or ends in, would have to sit on the line.
    const low = Math.min(home, lane),
      high = Math.max(home, lane);
    if (
      flowNodes.some(
        (n) =>
          n !== v &&
          !track.has(n) &&
          rank.get(n) === c &&
          laneOfNode.get(n) >= low &&
          laneOfNode.get(n) <= high,
      )
    )
      return false;
    return (
      clear(home, (s) => (down ? s > track.get(u) : s < track.get(u))) &&
      clear(lane, (s) => (down ? s < t : s > t))
    );
  };
  // Straight vertical lines from a step to the step under or over it in
  // its column. No other step may be placed across them.
  const verticals = [];
  const before = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  const onVertical = (lane, t, c) =>
    verticals.some(
      (x) =>
        x.c === c && before(x.top, [lane, t]) && before([lane, t], x.bottom),
    );
  const findTrack = (lane, r, from, u, v, e) => {
    const last =
      Math.max(from, ...[...cells[lane].keys()].map((k) => +k.split(":")[0])) +
      1;
    // A step whose flows all merge into steps on other routes prefers a row
    // with a clear line to the nearest of them.
    const merges = lineOut(v).some((f) => parentEdge.get(f.targetRef) === f)
      ? []
      : lineOut(v).filter(
          (f) =>
            laneOfNode.get(f.targetRef) === lane &&
            !is(f.sourceRef, "BoundaryEvent"),
        );
    const reach = merges.length
      ? Math.min(...merges.map((f) => rank.get(f.targetRef)))
      : r + 1;
    const outFree = (t) => {
      for (let s = r + 1; s < reach; s++) if (cell(lane, t, s)) return false;
      return true;
    };
    const canSitUnder = (t) => sitsUnder(v, u, e, lane, r, t, from);
    const slotFree = (t) =>
      canSitUnder(t)
        ? !cell(lane, t, col(u)) && !onVertical(lane, t, col(u))
        : !takenBy(lane, t, r, e) && !onVertical(lane, t, r);
    for (const strict of [true, false])
      for (const vertical of [true, false])
        for (let t = from; t <= last; t++)
          if (
            slotFree(t) &&
            (!u || pathFree(u, v, t, e, vertical)) &&
            (!strict || outFree(t))
          )
            return t;
    return last + 1;
  };
  // Depth-first order: the main route first, then each split's branches,
  // innermost first, so nested branches sit nearest their split.
  const order = flowNodes.toSorted(
    (a, b) =>
      compareKeys(key.get(a), key.get(b)) ||
      rank.get(a) - rank.get(b) ||
      nodes.indexOf(a) - nodes.indexOf(b),
  );
  for (const v of order) {
    const lane = laneOfNode.get(v),
      r = rank.get(v);
    const e = parentEdge.get(v);
    const u = e && hostOf(e.sourceRef);
    // An exception path starts below its activity.
    const start =
      u && laneOfNode.get(u) === lane
        ? track.get(u) + (is(e.sourceRef, "BoundaryEvent") ? 1 : 0)
        : 0;
    const t = findTrack(lane, r, start, u, v, e);
    track.set(v, t);
    // The nearest branch below a gateway sits right under it, reached by
    // one straight line down; the rest of the branch continues right.
    if (sitsUnder(v, u, e, lane, r, t, start) && !cell(lane, t, col(u))) {
      column.set(v, col(u));
      const ends = [
        [laneOfNode.get(u), track.get(u)],
        [lane, t],
      ].sort((a, b) => (before(a, b) ? -1 : 1));
      verticals.push({ c: col(u), top: ends[0], bottom: ends[1] });
    }
    const c = col(v);
    cells[lane].set(`${t}:${c}`, v);
    if (u && laneOfNode.get(u) === lane && c === r)
      reserve(lane, t, col(u) + (track.get(u) === t ? 1 : 0), r - 1, e);
    // The main route out of v keeps its track up to its next step, so
    // steps placed before that step stay off the line.
    const next = lineOut(v).filter(
      (f) =>
        laneOfNode.get(f.targetRef) === lane &&
        !is(f.sourceRef, "BoundaryEvent"),
    );
    const main = next.find((f) => parentEdge.get(f.targetRef) === f);
    if (main && main === lineOut(v)[0])
      reserve(lane, t, c + 1, rank.get(main.targetRef) - 1, main);
    else if (!lineOut(v).some((f) => parentEdge.get(f.targetRef) === f))
      // A step whose flows all merge into steps placed through other
      // routes keeps its line to the nearest of them clear.
      for (const f of next
        .toSorted((a, b) => rank.get(a.targetRef) - rank.get(b.targetRef))
        .slice(0, 1)) {
        const to = rank.get(f.targetRef) - 1;
        let free = true;
        for (let s = c + 1; s <= to; s++) if (cell(lane, t, s)) free = false;
        if (free) reserve(lane, t, c + 1, to, f);
      }
  }
  // A return path arrives at its target from above or below; an artifact
  // goes on the other side of a target that has one, else above its anchor.
  const returnTargets = new Set(
    edges.filter((e) => returns.has(e.id)).map((e) => e.targetRef),
  );
  for (const a of artifacts) {
    const lane = laneOfNode.get(a) ?? 0;
    laneOfNode.set(a, lane);
    const anchor = anchorOf.get(a);
    const step = anchor && returnTargets.has(anchor) ? 1 : -1;
    let t = anchor && track.has(anchor) ? track.get(anchor) + step : -1;
    while (isNode(cell(lane, t, rank.get(a)))) t += step;
    track.set(a, t);
    cells[lane].set(`${t}:${rank.get(a)}`, a);
  }
  const laneTracks = rows.map((_, lane) =>
    [
      ...new Set(
        nodes
          .filter((n) => laneOfNode.get(n) === lane)
          .map((n) => track.get(n)),
      ),
    ].sort((a, b) => a - b),
  );
  // Horizontal positions: one column per grid column, shared by every row
  // and lane, so steps in a column sit on one vertical center line. A
  // column is as wide as its widest step and label; the gap after it fits
  // the widest label of a flow leaving it.
  const x = new Map();
  const colOf = (n) => col(is(n, "FlowNode") ? n : anchorOf.get(n) || n);
  const lastCol = Math.max(0, ...nodes.map(colOf));
  // Per column: half the widest shape, and how far labels reach past it.
  const half = Array(lastCol + 1).fill(-1),
    reachLeft = Array(lastCol + 1).fill(0),
    reachRight = Array(lastCol + 1).fill(0);
  for (const n of nodes) {
    const c = colOf(n),
      w = sizes.get(n.id)[0];
    half[c] = Math.max(half[c], w / 2);
  }
  for (const n of nodes) {
    const c = colOf(n),
      w = sizes.get(n.id)[0];
    reachLeft[c] = Math.max(reachLeft[c], w / 2 + extentLeft(n) - half[c]);
    let right = w / 2 + extentRight(n);
    const own = boundaries.filter((b) => b.attachedToRef === n);
    if (own.length)
      right = Math.max(right, boundaryRight(n, own.at(-1)) + 30 - w / 2 - gap);
    reachRight[c] = Math.max(reachRight[c], right - half[c]);
  }
  // Every pair of neighbouring columns is the same distance apart: the
  // widest gap any pair needs for its labels.
  const used = [...half.keys()].filter((c) => half[c] >= 0);
  let spacing = gap;
  for (let i = 1; i < used.length; i++)
    spacing = Math.max(
      spacing,
      reachRight[used[i - 1]] + reachLeft[used[i]] + 10,
    );
  // A flow's name needs the gap only when it labels a line along a row;
  // a branch that drops to another row carries its name beside the drop.
  const alongRow = (e) => {
    const u = hostOf(e.sourceRef),
      v = e.targetRef;
    return (
      laneOfNode.get(u) === laneOfNode.get(v) && track.get(u) === track.get(v)
    );
  };
  for (const e of forward)
    if (
      e.name &&
      alongRow(e) &&
      colOf(e.targetRef) > colOf(hostOf(e.sourceRef))
    )
      spacing = Math.max(spacing, labelSize(e, true)[0] + 40);
  spacing = up(spacing);
  const center = Array(lastCol + 1).fill(left);
  let previous = null;
  for (const c of used) {
    center[c] =
      previous === null
        ? up(left + half[c] + reachLeft[c])
        : up(center[previous] + half[previous] + spacing + half[c]);
    previous = c;
  }
  for (const n of nodes) x.set(n, center[colOf(n)] - sizes.get(n.id)[0] / 2);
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
    // Each step of the run takes the next column to the right, from the
    // column of the step it revisits, while the columns are wide enough.
    at.set(
      last,
      x.get(target) + sizes.get(target.id)[0] / 2 - sizes.get(last.id)[0] / 2,
    );
    for (let i = 1; i < run.length; i++) {
      const next = run[i - 1],
        n = run[i];
      const min =
        at.get(next) +
        sizes.get(next.id)[0] +
        extentRight(next) +
        gap +
        extentLeft(n);
      const c = colOf(target) + i;
      const aligned =
        c <= lastCol ? center[c] - sizes.get(n.id)[0] / 2 : -Infinity;
      at.set(n, aligned >= min ? aligned : grid(min));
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
    // In its target's lane the run must sit on the row right next to the
    // target; anywhere else it is a detour, so lay it out forward instead.
    if (laneOfNode.get(target) === lane && t !== prefer)
      return place({
        ...input,
        rejectedChains: new Set([...rejectedChains, last]),
      });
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
      if (!is(e, "SequenceFlow") || chain.has(u) || chain.has(v)) return false;
      // A return from a lane above comes down into its target's top face.
      if (returns.has(e.id) && onTop(v) && laneOfNode.get(u) < laneIndex)
        return true;
      if (!onTop(u) || !onTop(v) || u === v) return false;
      if (returns.has(e.id)) return x.get(v) < x.get(u);
      return is(u, "Gateway") && between(u, v);
    }).length;
    return loops ? Math.min(loops, 4) * 20 + 20 : 0;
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
