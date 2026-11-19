import { template } from "../../src/domain/templates";
import {
  parseXML,
  create,
  addFlow,
  removeFlow,
  assignLane,
  laneOf,
  allLanes,
} from "../../src/domain/model";
export async function returnChain({
  forward = 2,
  returning = 1,
  returnLane = "Requester",
  reversed = false,
} = {}) {
  const d = await parseXML(await template()),
    process = d.rootElements.find((e) => e.$type === "bpmn:Process");
  const review = process.flowElements.find((e) => e.name === "Review request"),
    revise = process.flowElements.find((e) => e.name === "Revise request");
  function insert(source, name, lane) {
    const flow = source.outgoing[0],
      target = flow.targetRef;
    removeFlow(flow);
    const node = create("Task", { name }, process);
    process.flowElements.push(node);
    assignLane(node, lane);
    addFlow(process, source, node);
    addFlow(process, node, target);
    return node;
  }
  let step = review;
  for (let i = 0; i < forward; i++)
    step = insert(step, `Forward ${i + 1}`, laneOf(review));
  step = revise;
  const lane = allLanes(process).find((l) => l.name === returnLane);
  for (let i = 0; i < returning; i++)
    step = insert(step, `Return ${i + 1}`, lane);
  if (reversed) process.flowElements.reverse();
  return { definitions: d, review, revise, terminal: step };
}
