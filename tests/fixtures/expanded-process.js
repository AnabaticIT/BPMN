import topology from "./expanded-topology.json" with { type: "json" };
import { newDefinitions, addLane } from "../../src/domain/templates";
import { create, addFlow, assignLane } from "../../src/domain/model";

// A generic counterpart of the reported 136-node, nine-scope graph. It keeps
// topology and responsibility changes without storing the uploaded document.
export function expandedProcess() {
  const { d, process, pool } = newDefinitions("Expanded process example");
  pool.name = "Example team";
  function fill(scope, source) {
    const lanes = new Map(
      source.roles.map((role) => [role, addLane(scope, role)]),
    );
    const nodes = new Map();
    for (const item of source.nodes) {
      const number = Number(item.id.split("_")[1]);
      const name =
        item.kind === "SubProcess"
          ? `Expanded stage ${number}`
          : item.kind.endsWith("Gateway")
            ? "Have the required details been confirmed?"
            : item.kind === "StartEvent"
              ? "Start"
              : item.kind === "EndEvent"
                ? "Complete"
                : number % 3
                  ? "Review the supplied information and confirm the required details"
                  : "Prepare the next item";
      const node = create(item.kind, { id: item.id, name }, scope);
      scope.get("flowElements").push(node);
      assignLane(node, lanes.get(item.role));
      nodes.set(item.id, node);
      if (item.scope) fill(node, item.scope);
    }
    for (const [id, from, to, name] of source.edges) {
      const branching = source.edges.filter((e) => e[1] === from).length > 1;
      addFlow(scope, nodes.get(from), nodes.get(to), {
        id,
        name,
        ...(branching
          ? {
              conditionExpression: create("FormalExpression", {
                body: `choice = ${id.slice(-3)}`,
              }),
            }
          : {}),
      });
    }
  }
  fill(process, topology);
  return d;
}
