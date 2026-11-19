import { create, addFlow, assignLane, serialize } from "./model";
import { familyLawTemplate } from "./family-law";

export function newDefinitions(name = "Untitled process") {
  const d = create("Definitions", {
    targetNamespace: "https://anabaticit.com/bpmn-studio",
    exporter: "BPMN Studio",
    exporterVersion: "1.0.0",
  });
  const process = create("Process", { name, isExecutable: false }, d);
  const c = create("Collaboration", {}, d);
  const pool = create(
    "Participant",
    { name: "Process", processRef: process },
    c,
  );
  c.get("participants").push(pool);
  d.get("rootElements").push(process, c);
  return { d, process, pool };
}
export function addLane(scope, name) {
  let set = scope.laneSets?.[0];
  if (!set) {
    set = create("LaneSet", {}, scope);
    scope.get("laneSets").push(set);
  }
  const lane = create("Lane", { name }, set);
  set.get("lanes").push(lane);
  if (set.lanes.length === 1)
    for (const node of scope.flowElements || [])
      if (node.$instanceOf("bpmn:FlowNode")) assignLane(node, lane);
  return lane;
}
export async function template(name = "Purchase approval") {
  if (/^B0[0-8]$/.test(name)) {
    return familyLawTemplate(name);
  }
  const { d, process, pool } = newDefinitions(name);
  const lane = addLane(
    process,
    name === "Purchase approval" ? "Requester" : "Team",
  );
  const start = create("StartEvent", { name: "Request received" }, process);
  const end = create("EndEvent", { name: "Complete" }, process);
  process.get("flowElements").push(start, end);
  assignLane(start, lane);
  assignLane(end, lane);
  if (name !== "Purchase approval") {
    start.name = "Start";
    addFlow(process, start, end);
    return serialize(d);
  }
  pool.name = "Procurement";
  const approver = addLane(process, "Approver");
  const finance = addLane(process, "Finance");
  const submit = create("UserTask", { name: "Submit request" }, process);
  const review = create(
    "UserTask",
    {
      name: "Review request",
      documentation: [
        create("Documentation", {
          text: "Check the request details and budget.",
        }),
      ],
    },
    process,
  );
  const gateway = create("ExclusiveGateway", { name: "Approved?" }, process);
  const revise = create("UserTask", { name: "Revise request" }, process);
  const issue = create("Task", { name: "Issue purchase order" }, process);
  end.name = "Order placed";
  process.flowElements.push(submit, review, gateway, revise, issue);
  for (const node of [submit, revise]) assignLane(node, lane);
  for (const node of [review, gateway]) assignLane(node, approver);
  for (const node of [issue, end]) assignLane(node, finance);
  addFlow(process, start, submit);
  addFlow(process, submit, review);
  addFlow(process, review, gateway);
  addFlow(process, gateway, issue, {
    name: "Yes",
    conditionExpression: create("FormalExpression", {
      body: "approved = true",
    }),
  });
  gateway.default = addFlow(process, gateway, revise, { name: "No" });
  addFlow(process, revise, review);
  addFlow(process, issue, end);
  return serialize(d);
}
