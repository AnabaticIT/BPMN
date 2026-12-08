import { expect, it } from "vitest";
import { parseXML } from "../src/domain/model";
import { layout } from "../src/domain/layout";

// Small synthetic processes for gateway branching, loops and labels.
// nodes: [id, type, name, lane]; flows: [source, target, name]
function xml(nodes, flows, lanes = ["Lane A"]) {
  const laneXml = lanes
    .map(
      (lane, i) =>
        `<bpmn:lane id="Lane_${i}" name="${lane}">${nodes
          .filter((n) => (n[3] || 0) === i)
          .map((n) => `<bpmn:flowNodeRef>${n[0]}</bpmn:flowNodeRef>`)
          .join("")}</bpmn:lane>`,
    )
    .join("");
  const nodeXml = nodes
    .map(([id, type, name]) => {
      const incoming = flows
        .map((f, i) =>
          f[1] === id ? `<bpmn:incoming>F${i}</bpmn:incoming>` : "",
        )
        .join("");
      const outgoing = flows
        .map((f, i) =>
          f[0] === id ? `<bpmn:outgoing>F${i}</bpmn:outgoing>` : "",
        )
        .join("");
      return `<bpmn:${type} id="${id}" name="${name}">${incoming}${outgoing}</bpmn:${type}>`;
    })
    .join("");
  const flowXml = flows
    .map(
      ([s, t, name], i) =>
        `<bpmn:sequenceFlow id="F${i}" sourceRef="${s}" targetRef="${t}"${name ? ` name="${name}"` : ""} />`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" id="Defs" targetNamespace="https://example.com/test">
  <bpmn:collaboration id="Collab"><bpmn:participant id="P" name="Team" processRef="Process" /></bpmn:collaboration>
  <bpmn:process id="Process" isExecutable="false"><bpmn:laneSet id="LS">${laneXml}</bpmn:laneSet>${nodeXml}${flowXml}</bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram"><bpmndi:BPMNPlane id="Plane" bpmnElement="Collab" /></bpmndi:BPMNDiagram>
</bpmn:definitions>`;
}
const run = async (...args) => layout(await parseXML(xml(...args)));
const shapeOf = (g, id) => g.shapes.find((s) => s.element.id === id);
const flowOf = (g, s, t) =>
  g.connections.find(
    (c) => c.element.sourceRef.id === s && c.element.targetRef.id === t,
  );
const cx = (r) => r.x + r.width / 2;
const cy = (r) => r.y + r.height / 2;

it("sends a branch to a lower row out of the gateway's bottom, beside its label", async () => {
  const g = await run(
    [
      ["S", "startEvent", "Start"],
      ["T1", "task", "Check request"],
      ["G", "exclusiveGateway", "Request approved?"],
      ["T2", "task", "Approve request"],
      ["E1", "endEvent", "Approved"],
      ["T3", "task", "Explain refusal"],
      ["E2", "endEvent", "Refused"],
    ],
    [
      ["S", "T1"],
      ["T1", "G"],
      ["G", "T2", "Yes"],
      ["T2", "E1"],
      ["G", "T3", "No"],
      ["T3", "E2"],
    ],
  );
  const gate = shapeOf(g, "G");
  expect(flowOf(g, "G", "T2").points).toHaveLength(2);
  const no = flowOf(g, "G", "T3");
  expect(no.points[0]).toEqual({ x: cx(gate), y: gate.y + gate.height });
  // The branch label sits next to the gateway, not along the far end.
  expect(Math.abs(cx(no.label) - cx(gate))).toBeLessThan(120);
  expect(no.label.y - (gate.y + gate.height)).toBeLessThan(80);
  // The gateway's own label is to its lower left, clear of both faces.
  expect(gate.label.x + gate.label.width).toBe(cx(gate) - 20);
});

it("runs a loop between steps on the same row above that row", async () => {
  const g = await run(
    [
      ["S", "startEvent", "Start"],
      ["A", "task", "Draft document"],
      ["B", "task", "Review document"],
      ["C", "task", "Record review"],
      ["G", "exclusiveGateway", "Document ready?"],
      ["E", "endEvent", "Done"],
    ],
    [
      ["S", "A"],
      ["A", "B"],
      ["B", "C"],
      ["C", "G"],
      ["G", "E", "Yes"],
      ["G", "A", "No"],
    ],
  );
  const loop = flowOf(g, "G", "A").points;
  const top = Math.min(...["A", "B", "C"].map((id) => shapeOf(g, id).y));
  const gate = shapeOf(g, "G"),
    a = shapeOf(g, "A");
  expect(loop[0]).toEqual({ x: cx(gate), y: gate.y });
  expect(loop.at(-1)).toEqual({ x: cx(a), y: a.y });
  expect(loop).toHaveLength(4);
  expect(loop[1].y).toBeLessThan(top);
  // Nothing else crosses the row's straight line.
  for (const [s, t] of [
    ["A", "B"],
    ["B", "C"],
    ["C", "G"],
    ["G", "E"],
  ])
    expect(flowOf(g, s, t).points).toHaveLength(2);
});

it("takes a branch that skips steps on its row over the top", async () => {
  const g = await run(
    [
      ["S", "startEvent", "Start"],
      ["G", "exclusiveGateway", "Extra checks needed?"],
      ["A", "task", "Run first check"],
      ["B", "task", "Run second check"],
      ["J", "exclusiveGateway", ""],
      ["E", "endEvent", "Checked"],
    ],
    [
      ["S", "G"],
      ["G", "A", "Yes"],
      ["A", "B"],
      ["B", "J"],
      ["G", "J", "No"],
      ["J", "E"],
    ],
  );
  const gate = shapeOf(g, "G");
  expect(flowOf(g, "G", "A").points).toHaveLength(2);
  const skip = flowOf(g, "G", "J").points;
  expect(skip[0]).toEqual({ x: cx(gate), y: gate.y });
  const top = Math.min(...["A", "B"].map((id) => shapeOf(g, id).y));
  expect(Math.max(...skip.slice(1, -1).map((p) => p.y))).toBeLessThan(top);
});

it("puts rework steps that revisit a step far back beside their decision", async () => {
  // "Prepare for meeting" revisits a step several columns back. It sits
  // right after the gateway that leads to it, reached by a short line,
  // instead of under the step it revisits at the end of a line across the
  // diagram. Every return step's incoming line stays clear of other shapes.
  const g = await run(
    [
      ["S", "startEvent", "Start"],
      ["A", "task", "Receive brief"],
      ["B", "task", "Gather evidence"],
      ["C", "task", "Hold review meeting"],
      ["D", "task", "Confirm outcome"],
      ["G1", "exclusiveGateway", "Resolved?"],
      ["E", "endEvent", "Resolved"],
      ["G2", "exclusiveGateway", "Next step?"],
      ["R1", "task", "Prepare for meeting"],
      ["R2", "task", "Prepare agreement"],
    ],
    [
      ["S", "A"],
      ["A", "B"],
      ["B", "C"],
      ["C", "D"],
      ["D", "G1"],
      ["G1", "E", "Yes"],
      ["G1", "G2", "No"],
      ["G2", "R1", "Meeting"],
      ["R1", "B"],
      ["G2", "R2", "Agreement"],
      ["R2", "D"],
    ],
  );
  const gateway = shapeOf(g, "G2");
  for (const r of ["R1", "R2"]) {
    if (r === "R1") {
      const step = shapeOf(g, r);
      expect(step.x).toBeGreaterThan(gateway.x + gateway.width);
      expect(step.x - (gateway.x + gateway.width)).toBeLessThanOrEqual(200);
    }
    const into = g.connections.find((c) => c.element.targetRef.id === r);
    expect(into.points.length).toBeLessThanOrEqual(3);
    for (const [a, b] of into.points
      .slice(1)
      .map((p, i) => [into.points[i], p]))
      for (const other of g.shapes.filter(
        (s) =>
          s.element.$type !== "bpmn:Lane" &&
          s.element.$type !== "bpmn:Participant" &&
          s.element.id !== r &&
          s.element.id !== "G2",
      ))
        expect(
          Math.min(a.x, b.x) < other.x + other.width &&
            Math.max(a.x, b.x) > other.x &&
            Math.min(a.y, b.y) < other.y + other.height &&
            Math.max(a.y, b.y) > other.y,
          `${r} line crosses ${other.element.id}`,
        ).toBe(false);
  }
});

it("does not spread the whole diagram to fit one branch label", async () => {
  const g = await run(
    [
      ["S", "startEvent", "Start"],
      ["A", "task", "Check submission"],
      ["G", "exclusiveGateway", "Submission accepted?"],
      ["B", "task", "Correct and resubmit", 1],
      ["C", "task", "Record submission"],
      ["D", "task", "Notify client"],
      ["E", "endEvent", "Submitted"],
    ],
    [
      ["S", "A"],
      ["A", "G"],
      ["G", "B", "Rejected / correction requested"],
      ["B", "C"],
      ["G", "C", "Accepted"],
      ["C", "D"],
      ["D", "E"],
    ],
    ["Owner", "Support"],
  );
  // The branch name sits beside the drop to the other lane, so the gaps
  // stay at the size the short row label needs.
  const c = shapeOf(g, "C"),
    d = shapeOf(g, "D");
  expect(d.x - c.x - c.width).toBeLessThanOrEqual(120);
  // The last lane reaches the bottom of its pool.
  const pool = g.shapes.find((s) => s.element.$type === "bpmn:Participant");
  const lanes = g.shapes.filter((s) => s.element.$type === "bpmn:Lane");
  expect(Math.max(...lanes.map((l) => l.y + l.height))).toBe(
    pool.y + pool.height,
  );
});

it("puts a gateway's lower branch straight under the gateway", async () => {
  const g = await run(
    [
      ["S", "startEvent", "Start"],
      ["A", "task", "Prepare hearing"],
      ["G", "exclusiveGateway", "Interim hearing needed?"],
      ["B", "task", "Exchange disclosure"],
      ["E", "endEvent", "Done"],
      ["I", "task", "Prepare for interim"],
      ["F", "endEvent", "Interim listed"],
    ],
    [
      ["S", "A"],
      ["A", "G"],
      ["G", "B", "No"],
      ["G", "I", "Yes"],
      ["I", "F"],
      ["B", "E"],
    ],
  );
  const gw = shapeOf(g, "G"),
    i = shapeOf(g, "I");
  expect(cx(i)).toBe(cx(gw));
  expect(i.y).toBeGreaterThan(gw.y);
  expect(flowOf(g, "G", "I").points).toHaveLength(2);
});

it("puts the next step in another lane straight above or below its step", async () => {
  const g = await run(
    [
      ["S", "startEvent", "Draft needed", 1],
      ["D", "task", "Provide draft", 1],
      ["R", "task", "Review substance", 0],
      ["T", "task", "Send to client", 0],
      ["E", "endEvent", "Sent", 0],
    ],
    [
      ["S", "D"],
      ["D", "R"],
      ["R", "T"],
      ["T", "E"],
    ],
    ["Solicitor", "Legal support"],
  );
  const p = shapeOf(g, "D"),
    r = shapeOf(g, "R");
  expect(cx(r)).toBe(cx(p));
  expect(flowOf(g, "D", "R").points).toHaveLength(2);
});

it("keeps a straight line across lanes clear of other steps", async () => {
  // The end event sits over its step only when no other step of that
  // column would have to sit on the line between them.
  const g = await run(
    [
      ["S", "startEvent", "Start", 1],
      ["A", "task", "Verify filing", 1],
      ["G", "exclusiveGateway", "Copy correct?", 0],
      ["R", "task", "Retain copy", 1],
      ["X", "task", "Resolve discrepancy", 0],
      ["E", "endEvent", "Filed", 0],
    ],
    [
      ["S", "A"],
      ["A", "G"],
      ["G", "R", "Yes"],
      ["G", "X", "No"],
      ["R", "E"],
      ["X", "A"],
    ],
    ["Solicitor", "Legal support"],
  );
  const shapes = g.shapes.filter(
    (s) =>
      s.element.$type.startsWith("bpmn:") &&
      !/Lane|Participant/.test(s.element.$type),
  );
  for (const c of g.connections) {
    const p = c.points;
    if (p.length !== 2 || p[0].x !== p[1].x) continue;
    const [y0, y1] = [p[0].y, p[1].y].sort((a, b) => a - b);
    for (const s of shapes) {
      if (
        s.element === c.element.sourceRef ||
        s.element === c.element.targetRef
      )
        continue;
      const across =
        s.x < p[0].x &&
        s.x + s.width > p[0].x &&
        s.y < y1 &&
        s.y + s.height > y0;
      expect(across, `${s.element.id} sits on a vertical line`).toBe(false);
    }
  }
  // Labels of events with a line straight down sit off that line.
  const start = shapeOf(g, "S");
  if (start.label && cx(shapeOf(g, "A")) === cx(start))
    expect(start.label.x + start.label.width).toBeLessThanOrEqual(
      cx(start) - 20,
    );
});

it("sizes a task so its whole name fits inside the box", async () => {
  const g = await run(
    [
      ["S", "startEvent", "Start"],
      [
        "A",
        "task",
        "Carry out required transfers, payments and other implementation steps",
      ],
      ["E", "endEvent", "Done"],
    ],
    [
      ["S", "A"],
      ["A", "E"],
    ],
  );
  const a = shapeOf(g, "A");
  expect(a.width).toBeGreaterThan(140);
  expect(a.height).toBeGreaterThanOrEqual(100);
});
