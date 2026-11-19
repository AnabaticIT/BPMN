import data from "./family-law-data.json" with { type: "json" };
import { create, addFlow, assignLane, serialize } from "./model";
import { newDefinitions, addLane } from "./templates";

export const familyLawTemplates = data.map(({ id, title, purpose }) => ({
  id,
  title,
  purpose,
}));

export async function familyLawTemplate(id) {
  const source = data.find((p) => p.id === id);
  if (!source) throw new Error(`Unknown family law workflow: ${id}`);
  const { d, process, pool } = newDefinitions(source.title);
  process.id = source.id;
  pool.name = "Law firm";
  if (source.nodes.some((node) => node.call))
    d.$attrs["xmlns:familylaw"] = d.targetNamespace;
  process.documentation = [
    create("Documentation", {
      text: source.purpose + "\n" + source.rules.join("\n"),
    }),
  ];
  const lanes = new Map(
    [...new Set(source.nodes.map((n) => n.owner))].map((role) => [
      role,
      addLane(process, role),
    ]),
  );
  const nodes = new Map();
  for (const node of source.nodes) {
    const kind = node.kind[0].toUpperCase() + node.kind.slice(1);
    const details = [
      node.evidence,
      node.state && `Document state: ${node.state}`,
      node.call &&
        `Related workflow: ${node.call}. Open it through New diagram > Family law workflows.`,
    ]
      .filter(Boolean)
      .join("\n");
    const element = create(
      kind,
      {
        id: `${id}_${node.id}`,
        name: node.text,
        ...(details
          ? { documentation: [create("Documentation", { text: details })] }
          : {}),
        ...(node.call ? { calledElement: `familylaw:${node.call}` } : {}),
      },
      process,
    );
    process.get("flowElements").push(element);
    assignLane(element, lanes.get(node.owner));
    nodes.set(node.id, element);
  }
  source.edges.forEach((edge, index) => {
    const from = nodes.get(edge.source);
    const branching =
      from.$instanceOf("bpmn:ExclusiveGateway") &&
      source.edges.filter((e) => e.source === edge.source).length > 1;
    addFlow(process, from, nodes.get(edge.target), {
      id: `${id}_F${index}`,
      name: edge.label,
      ...(branching
        ? {
            conditionExpression: create("FormalExpression", {
              body: edge.label || "Applicable outcome",
            }),
          }
        : {}),
    });
  });
  return serialize(d);
}
