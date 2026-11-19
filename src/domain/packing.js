// Place unbranching runs as units, then give the chosen forward route the
// first track. A bypass reserves a corridor only when both of its endpoints
// will actually share that track.
export function packTracks(
  nodes,
  edges,
  { interval, rankY, primary, returnOnly },
) {
  const members = new Set(nodes),
    groups = new Set(),
    groupOf = new Map();
  for (const node of nodes) {
    const group = [node];
    groups.add(group);
    groupOf.set(node, group);
  }
  const overlaps = (a, b) => {
    const [a0, a1] = interval(a),
      [b0, b1] = interval(b);
    return a0 < b1 + 60 && a1 + 60 > b0;
  };
  const localEdges = edges.filter(
    (edge) =>
      edge.$type === "bpmn:SequenceFlow" &&
      members.has(edge.sourceRef) &&
      members.has(edge.targetRef),
  );
  for (const edge of localEdges) {
    if (
      edge.sourceRef.outgoing?.length !== 1 ||
      edge.targetRef.incoming?.length !== 1
    )
      continue;
    const a = groupOf.get(edge.sourceRef),
      b = groupOf.get(edge.targetRef);
    if (a === b || a.some((node) => b.some((other) => overlaps(node, other))))
      continue;
    for (const node of b) {
      a.push(node);
      groupOf.set(node, a);
    }
    groups.delete(b);
  }
  const corridors = localEdges
    .filter(
      (edge) =>
        primary.edges.has(edge.id) || edge.sourceRef.outgoing?.length === 1,
    )
    .map((edge) => ({
      ends: [edge.sourceRef, edge.targetRef],
      left: Math.min(interval(edge.sourceRef)[0], interval(edge.targetRef)[0]),
      right: Math.max(interval(edge.sourceRef)[1], interval(edge.targetRef)[1]),
    }));
  const tracks = [],
    placed = new Map();
  const priority = (group) =>
    group.some((node) => primary.nodes.has(node.id))
      ? 0
      : group.every((node) => returnOnly.has(node))
        ? 2
        : 1;
  const ordered = [...groups].sort(
    (a, b) =>
      priority(a) - priority(b) ||
      Math.min(...a.map(rankY)) - Math.min(...b.map(rankY)) ||
      Math.min(...a.map((node) => interval(node)[0])) -
        Math.min(...b.map((node) => interval(node)[0])),
  );
  for (const group of ordered) {
    const inGroup = new Set(group);
    const blocksCorridor = (node, other, track) =>
      corridors.some((c) => {
        if (!c.ends.includes(node) || c.ends.includes(other)) return false;
        const peer = c.ends.find((end) => end !== node);
        if ((inGroup.has(peer) ? track : placed.get(peer)) !== track)
          return false;
        const [left, right] = interval(other);
        return left < c.right && right > c.left;
      });
    let index = tracks.findIndex(
      (track, i) =>
        !group.some((node) =>
          track.some(
            (other) =>
              overlaps(node, other) ||
              blocksCorridor(node, other, i) ||
              blocksCorridor(other, node, i),
          ),
        ),
    );
    if (index === -1) {
      index = tracks.length;
      tracks.push([]);
    }
    tracks[index].push(...group);
    group.forEach((node) => placed.set(node, index));
  }
  return tracks;
}
