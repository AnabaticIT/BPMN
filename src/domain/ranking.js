// Reverse simple return chains only in the ranking graph, never in BPMN XML.
export function returnChainEdges(nodes, edges) {
  const ids = new Set(nodes.map((n) => n.id));
  const flows = edges.filter(
    (e) =>
      e.$type === "bpmn:SequenceFlow" &&
      ids.has(e.sourceRef?.id) &&
      ids.has(e.targetRef?.id),
  );
  const incoming = (id) => flows.filter((e) => e.targetRef.id === id);
  const outgoing = (id) => flows.filter((e) => e.sourceRef.id === id);
  const state = new Map(),
    reversed = new Set();
  function visit(id) {
    state.set(id, 1);
    for (const edge of outgoing(id)) {
      const target = edge.targetRef.id;
      if (!state.has(target)) visit(target);
      else if (state.get(target) === 1) {
        const chain = [edge];
        let current = id;
        const seen = new Set([current]);
        while (incoming(current).length === 1) {
          const previous = incoming(current)[0],
            parent = previous.sourceRef.id;
          if (
            parent === target ||
            seen.has(parent) ||
            outgoing(current).length !== 1
          )
            break;
          chain.push(previous);
          current = parent;
          seen.add(parent);
          if (outgoing(current).length > 1) {
            chain.forEach((e) => reversed.add(e.id));
            break;
          }
        }
      }
    }
    state.set(id, 2);
  }
  const priority = (n) =>
    n.$type === "bpmn:StartEvent" ? 0 : incoming(n.id).length === 0 ? 1 : 2;
  for (const n of nodes.toSorted((a, b) => priority(a) - priority(b)))
    if (!state.has(n.id)) visit(n.id);
  return reversed;
}
