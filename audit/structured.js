// Structured (block) processes resemble hand-drawn BPMN: sequences, nested
// splits and joins, loops, boundary handlers and lane changes.
import { create, addFlow, assignLane, serialize } from "../src/domain/model";
import { newDefinitions, addLane } from "../src/domain/templates";
import { rng } from "./generate";
export async function structured(
  seed,
  { size = 14, lanes = 3, pools = 1 } = {},
) {
  const r = rng(seed);
  const { d, process } = newDefinitions(`Structured ${seed}`);
  const laneList = Array.from({ length: lanes }, (_, i) =>
    addLane(
      process,
      ["Customer", "Sales", "Finance", "Warehouse"][i] || `Lane ${i}`,
    ),
  );
  let lane = laneList[0];
  let budget = size;
  let n = 0;
  const node = (type, name, attrs = {}) => {
    const e = create(type, { name, ...attrs }, process);
    process.get("flowElements").push(e);
    if (laneList.length && r() < 0.25)
      lane = laneList[Math.floor(r() * laneList.length)];
    assignLane(e, lane);
    return e;
  };
  const flow = (a, b, attrs) => addFlow(process, a, b, attrs);
  // Returns [entry, exit]
  function block(depth) {
    const roll = r();
    if (budget <= 0 || depth > 3 || roll < 0.35) {
      budget--;
      const t = node(r() < 0.5 ? "UserTask" : "Task", `Step ${++n}`);
      if (r() < 0.12) {
        const b = create(
          "BoundaryEvent",
          { name: "Timeout", attachedToRef: t, cancelActivity: true },
          process,
        );
        const def = create("TimerEventDefinition", {}, b);
        def.timeDuration = create("FormalExpression", { body: "PT1H" }, def);
        b.eventDefinitions = [def];
        process.get("flowElements").push(b);
        assignLane(b, lane);
        const h = node("Task", `Handle ${n}`);
        const end = node("EndEvent", "Escalated");
        flow(b, h);
        flow(h, end);
      }
      return [t, t];
    }
    if (roll < 0.6) {
      const a = block(depth + 1),
        b = block(depth + 1);
      flow(a[1], b[0]);
      return [a[0], b[1]];
    }
    if (roll < 0.85) {
      const parallel = r() < 0.4;
      const type = parallel ? "ParallelGateway" : "ExclusiveGateway";
      const split = node(type, parallel ? "" : `Decision ${++n}?`);
      const k = 2 + Math.floor(r() * 2);
      const branches = Array.from({ length: k }, () => block(depth + 1));
      const join = node(type, "");
      branches.forEach(([a, b], i) => {
        const f = flow(
          split,
          a,
          parallel ? {} : { name: i ? `Option ${i}` : "Yes" },
        );
        if (!parallel) {
          if (i === 0) split.default = f;
          else
            f.conditionExpression = create("FormalExpression", {
              body: `x = ${i}`,
            });
        }
        flow(b, join);
      });
      budget--;
      return [split, join];
    }
    const merge = node("ExclusiveGateway", "");
    const body = block(depth + 1);
    const check = node("ExclusiveGateway", `Done ${++n}?`);
    flow(merge, body[0]);
    flow(body[1], check);
    const back = flow(check, merge, { name: "No" });
    back.conditionExpression = create("FormalExpression", {
      body: "done = false",
    });
    return [merge, check];
  }
  const start = node("StartEvent", "Start");
  const [a, b] = block(0);
  let tail = b;
  while (budget > 0) {
    const x = block(1);
    flow(tail, x[0]);
    tail = x[1];
  }
  const end = node("EndEvent", "End");
  flow(start, a);
  flow(tail, end);
  return serialize(d);
}
