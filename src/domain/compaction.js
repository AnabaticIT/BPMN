// Dagre supplies ordering and tracks. These constraints remove empty columns
// without making one lane inherit the length of a branch in another lane.
export function compactTracks({ tracks, edges, returns, extent, left, gap }) {
  const shapes = tracks.flat(),
    index = new Map(shapes.map((s, i) => [s.element, i])),
    trackOf = new Map(),
    constraints = [];
  const center = (s) => s.x + s.width / 2;
  const separate = (a, b) =>
    constraints.push({
      a: index.get(a.element),
      b: index.get(b.element),
      distance: extent(a).right + gap + extent(b).left,
    });
  for (const [i, track] of tracks.entries()) {
    track.sort((a, b) => center(a) - center(b));
    track.forEach((s) => trackOf.set(s.element, i));
    for (let j = 1; j < track.length; j++) separate(track[j - 1], track[j]);
  }
  const alignments = [];
  for (const edge of edges) {
    const a = index.get(edge.sourceRef),
      b = index.get(edge.targetRef);
    if (a === undefined || b === undefined || a === b) continue;
    const source = shapes[a],
      target = shapes[b];
    if (trackOf.get(edge.sourceRef) === trackOf.get(edge.targetRef)) continue;
    if (!returns.has(edge.id)) {
      // Preserve the forward ordering chosen by the cycle-aware ranker.
      if (center(source) < center(target)) separate(source, target);
      else if (center(source) === center(target)) alignments.push([a, b]);
    } else if (
      edge.sourceRef.outgoing?.length === 1 &&
      edge.targetRef.outgoing?.some((e) => !returns.has(e.id))
    ) {
      // A run can end directly above/below the work it revisits, regardless
      // of how many tasks or gateways preceded it in the return path.
      alignments.unshift([a, b]);
    }
  }
  function solve(groups) {
    const graph = new Map();
    shapes.forEach((s, i) => {
      const key = groups[i];
      if (!graph.has(key))
        graph.set(key, { next: new Map(), incoming: 0, x: 0 });
      const node = graph.get(key);
      node.x = Math.max(node.x, Math.ceil((left + extent(s).left) / 10) * 10);
    });
    for (const { a, b, distance } of constraints) {
      const from = groups[a],
        to = groups[b];
      if (from === to) return null;
      const next = graph.get(from).next;
      if (!next.has(to)) graph.get(to).incoming++;
      next.set(to, Math.max(next.get(to) || 0, Math.ceil(distance / 10) * 10));
    }
    const ready = [...graph.keys()].filter((key) => !graph.get(key).incoming);
    let count = 0;
    for (let i = 0; i < ready.length; i++) {
      const node = graph.get(ready[i]);
      count++;
      for (const [key, distance] of node.next) {
        const target = graph.get(key);
        target.x = Math.max(target.x, node.x + distance);
        if (!--target.incoming) ready.push(key);
      }
    }
    return count === graph.size ? groups.map((key) => graph.get(key).x) : null;
  }
  let groups = shapes.map((_, i) => i),
    positions = solve(groups);
  if (!positions) return; // Keep the safe rank geometry if order is ambiguous.
  for (const [a, b] of alignments) {
    if (groups[a] === groups[b]) continue;
    const candidate = groups.map((key) =>
        key === groups[b] ? groups[a] : key,
      ),
      next = solve(candidate);
    // An alignment must never collapse ordered objects onto one another or
    // introduce a cycle. Remaining routes can use centered orthogonal bends.
    if (next) {
      groups = candidate;
      positions = next;
    }
  }
  shapes.forEach((s, i) => {
    s.x = positions[i] - s.width / 2;
  });
}
