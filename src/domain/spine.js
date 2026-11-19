// Choose a continuous forward route before allocating branch tracks. Dagre's
// vertical order alone can put every bypass on the baseline and split the
// actual serial route across several rows.
export function primaryPath(nodes, edges, returns, rankX) {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const forward = edges.filter(
    (edge) =>
      edge.$type === "bpmn:SequenceFlow" &&
      byId.has(edge.sourceRef?.id) &&
      byId.has(edge.targetRef?.id) &&
      !returns.has(edge.id) &&
      rankX(edge.sourceRef) < rankX(edge.targetRef),
  );
  const outgoing = new Map(nodes.map((node) => [node.id, []]));
  for (const edge of forward) outgoing.get(edge.sourceRef.id).push(edge);
  const length = new Map(),
    next = new Map();
  for (const node of nodes.toSorted((a, b) => rankX(b) - rankX(a))) {
    const choices = outgoing
      .get(node.id)
      .toSorted(
        (a, b) =>
          (length.get(b.targetRef.id) || 0) -
            (length.get(a.targetRef.id) || 0) || a.id.localeCompare(b.id),
      );
    const edge = choices[0];
    length.set(node.id, 1 + (edge ? length.get(edge.targetRef.id) : 0));
    if (edge) next.set(node.id, edge);
  }
  let starts = nodes.filter((node) => node.$type === "bpmn:StartEvent");
  if (!starts.length)
    starts = nodes.filter(
      (node) => !forward.some((edge) => edge.targetRef === node),
    );
  const result = { nodes: new Set(), edges: new Set() };
  for (let node of starts) {
    while (node && !result.nodes.has(node.id)) {
      result.nodes.add(node.id);
      const edge = next.get(node.id);
      if (edge) result.edges.add(edge.id);
      node = edge?.targetRef;
    }
  }
  return result;
}
