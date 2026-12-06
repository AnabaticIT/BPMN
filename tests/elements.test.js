import { describe, it, expect } from "vitest";
import { template } from "../src/domain/templates";
import { parseXML, find, is, walk } from "../src/domain/model";
import { processDocument } from "../src/domain/engine";
import { layout } from "../src/domain/layout";
import { metrics } from "../audit/metrics";

const named = (doc, name) => doc.elements.find((e) => e.name === name);
const errors = (doc) => doc.issues.filter((i) => i.severity === "error");
async function edit(doc, action) {
  return processDocument(doc.xml, action);
}
async function start() {
  return processDocument(await template());
}
// Every result must be importable, laid out without overlaps, and free of
// structural errors unless a test expects one.
async function clean(doc) {
  expect(errors(doc)).toEqual([]);
  const d = await parseXML(doc.xml);
  const m = metrics(layout(d));
  expect(m.overlaps).toEqual([]);
  expect(m.nonOrthogonal).toBe(0);
  expect(m.edgeThroughShape).toEqual([]);
  return d;
}

describe("BPMN element coverage", () => {
  it("adds and converts call activities, complex gateways and markers", async () => {
    let doc = await start();
    const submit = named(doc, "Submit request");
    doc = await edit(doc, { type: "add", kind: "CallActivity", id: submit.id });
    const call = doc.elements.find((e) => e.id === doc.selectedId);
    expect(call.kind).toBe("CallActivity");
    expect(call.incoming).toHaveLength(1);
    expect(call.outgoing).toHaveLength(1);
    doc = await edit(doc, {
      type: "update",
      id: submit.id,
      field: "kind",
      value: "CallActivity",
    });
    doc = await edit(doc, {
      type: "update",
      id: submit.id,
      field: "marker",
      value: "Parallel",
    });
    const review = named(doc, "Review request");
    doc = await edit(doc, {
      type: "update",
      id: review.id,
      field: "marker",
      value: "Loop",
    });
    const d = await clean(doc);
    expect(is(find(d, submit.id), "CallActivity")).toBe(true);
    expect(find(d, submit.id).loopCharacteristics.isSequential).toBe(false);
    expect(
      is(find(d, review.id).loopCharacteristics, "StandardLoopCharacteristics"),
    ).toBe(true);
    const gateway = named(doc, "Approved?");
    doc = await edit(doc, {
      type: "update",
      id: gateway.id,
      field: "kind",
      value: "ComplexGateway",
    });
    expect(named(doc, "Approved?").kind).toBe("ComplexGateway");
  });

  it("keeps a subprocess's contents when it becomes a transaction or ad-hoc subprocess", async () => {
    let doc = await start();
    doc = await edit(doc, {
      type: "add",
      kind: "SubProcess",
      id: named(doc, "Submit request").id,
    });
    const sub = doc.selectedId;
    for (const value of ["Transaction", "AdHocSubProcess", "SubProcess"]) {
      doc = await edit(doc, { type: "update", id: sub, field: "kind", value });
      const d = await parseXML(doc.xml);
      expect(find(d, sub).$type).toBe(`bpmn:${value}`);
      expect(
        find(d, sub).flowElements.filter((e) => is(e, "FlowNode")),
      ).toHaveLength(2);
    }
    await clean(doc);
  });

  it("offers cancel events only for transactions", async () => {
    let doc = await start();
    doc = await edit(doc, {
      type: "add",
      kind: "Transaction",
      id: named(doc, "Submit request").id,
    });
    const transaction = doc.selectedId;
    doc = await edit(doc, {
      type: "add",
      kind: "BoundaryEvent",
      id: transaction,
    });
    const boundary = doc.selectedId;
    expect(
      doc.elements.find((e) => e.id === boundary).eventOptions,
    ).toContain("Cancel");
    doc = await edit(doc, {
      type: "update",
      id: boundary,
      field: "event",
      value: "Cancel",
    });
    const d = await parseXML(doc.xml);
    const end = find(d, transaction).flowElements.find((e) =>
      is(e, "EndEvent"),
    );
    doc = await edit(doc, {
      type: "update",
      id: end.id,
      field: "event",
      value: "Cancel",
    });
    expect(
      doc.elements.find((e) => e.id === boundary).canInterrupt,
    ).toBe(false);
    const task = named(doc, "Review request");
    doc = await edit(doc, { type: "add", kind: "BoundaryEvent", id: task.id });
    expect(
      doc.elements.find((e) => e.id === doc.selectedId).eventOptions,
    ).not.toContain("Cancel");
    await expect(
      edit(doc, {
        type: "update",
        id: doc.selectedId,
        field: "event",
        value: "Cancel",
      }),
    ).rejects.toThrow();
  });

  it("adds an event subprocess with a triggered, optionally non-interrupting start", async () => {
    let doc = await start();
    doc = await edit(doc, {
      type: "add",
      kind: "EventSubProcess",
      id: named(doc, "Review request").id,
    });
    const sub = doc.selectedId;
    let d = await parseXML(doc.xml);
    const startEvent = find(d, sub).flowElements.find((e) =>
      is(e, "StartEvent"),
    );
    expect(find(d, sub).triggeredByEvent).toBe(true);
    expect(find(d, sub).incoming || []).toHaveLength(0);
    const info = doc.elements.find((e) => e.id === startEvent.id);
    expect(info.eventOptions).toEqual(
      expect.arrayContaining(["Error", "Escalation", "Compensate", "Message"]),
    );
    doc = await edit(doc, {
      type: "update",
      id: startEvent.id,
      field: "interrupting",
      value: false,
    });
    d = await clean(doc);
    expect(find(d, startEvent.id).isInterrupting).toBe(false);
    doc = await edit(doc, {
      type: "update",
      id: startEvent.id,
      field: "event",
      value: "Error",
    });
    d = await parseXML(doc.xml);
    expect(find(d, startEvent.id).isInterrupting).toBe(true);
    expect(
      doc.elements.find((e) => e.id === startEvent.id).canInterrupt,
    ).toBe(false);
    await clean(doc);
  });

  it("toggles non-interrupting boundary events", async () => {
    let doc = await start();
    doc = await edit(doc, {
      type: "add",
      kind: "BoundaryEvent",
      id: named(doc, "Review request").id,
    });
    doc = await edit(doc, {
      type: "update",
      id: doc.selectedId,
      field: "interrupting",
      value: false,
    });
    const d = await parseXML(doc.xml);
    expect(find(d, doc.selectedId).cancelActivity).toBe(false);
  });

  it("splits a throw event into a named link pair without changing the flow", async () => {
    let doc = await start();
    doc = await edit(doc, {
      type: "add",
      kind: "IntermediateThrowEvent",
      id: named(doc, "Submit request").id,
    });
    const thrower = doc.selectedId;
    doc = await edit(doc, {
      type: "update",
      id: thrower,
      field: "name",
      value: "To review",
    });
    doc = await edit(doc, {
      type: "update",
      id: thrower,
      field: "event",
      value: "Link",
    });
    let d = await clean(doc);
    const catcher = walk(d).find(
      (e) => is(e, "IntermediateCatchEvent") && e.name === "To review",
    );
    expect(catcher.eventDefinitions[0].name).toBe("To review");
    expect(find(d, thrower).outgoing || []).toHaveLength(0);
    expect(catcher.outgoing[0].targetRef.name).toBe("Review request");
    doc = await edit(doc, {
      type: "update",
      id: thrower,
      field: "name",
      value: "Continue",
    });
    d = await parseXML(doc.xml);
    expect(find(d, catcher.id).name).toBe("Continue");
    expect(find(d, catcher.id).eventDefinitions[0].name).toBe("Continue");
    await expect(
      edit(doc, { type: "connect", id: thrower, target: catcher.id }),
    ).rejects.toThrow(/link/i);
  });

  it("creates a compensation handler for a compensation boundary event", async () => {
    let doc = await start();
    const issue = named(doc, "Issue purchase order");
    doc = await edit(doc, { type: "add", kind: "BoundaryEvent", id: issue.id });
    const boundary = doc.selectedId;
    doc = await edit(doc, {
      type: "update",
      id: boundary,
      field: "event",
      value: "Compensate",
    });
    const d = await clean(doc);
    const handler = walk(d).find((e) => e.isForCompensation);
    expect(handler.name).toBe("Undo Issue purchase order");
    expect(
      walk(d).some(
        (e) =>
          is(e, "Association") &&
          e.sourceRef?.id === boundary &&
          e.targetRef === handler,
      ),
    ).toBe(true);
    // The handler sits below its activity, not in the main row.
    const g = layout(d);
    const host = g.shapes.find((s) => s.element.id === issue.id),
      placed = g.shapes.find((s) => s.element === handler);
    expect(placed.y).toBeGreaterThan(host.y + host.height);
  });

  it("links data objects and stores through data associations", async () => {
    let doc = await start();
    const review = named(doc, "Review request");
    doc = await edit(doc, {
      type: "add",
      kind: "DataStoreReference",
      id: review.id,
    });
    const store = doc.selectedId;
    let d = await clean(doc);
    const output = find(d, review.id).dataOutputAssociations[0];
    expect(output.targetRef.id).toBe(store);
    expect(find(d, store).dataStoreRef).toBeTruthy();
    const g = layout(d);
    expect(g.connections.some((c) => c.element.id === output.id)).toBe(true);
    doc = await edit(doc, {
      type: "update",
      id: output.id,
      field: "direction",
      value: "input",
    });
    d = await clean(doc);
    const input = find(d, review.id).dataInputAssociations[0];
    expect(input.sourceRef[0].id).toBe(store);
    expect(input.targetRef).toBeTruthy();
    expect(find(d, review.id).dataOutputAssociations || []).toHaveLength(0);
    doc = await edit(doc, { type: "delete", id: store });
    d = await clean(doc);
    expect(find(d, review.id).dataInputAssociations || []).toHaveLength(0);
  });

  it("groups steps and frames them", async () => {
    let doc = await start();
    const review = named(doc, "Review request"),
      gateway = named(doc, "Approved?");
    doc = await edit(doc, { type: "add", kind: "Group", id: review.id });
    const group = doc.selectedId;
    doc = await edit(doc, {
      type: "update",
      id: group,
      field: "name",
      value: "Approval",
    });
    doc = await edit(doc, {
      type: "update",
      id: gateway.id,
      field: "group",
      value: group,
    });
    const d = await clean(doc);
    const g = layout(d);
    const frame = g.shapes.find((s) => s.element.id === group);
    for (const id of [review.id, gateway.id]) {
      const s = g.shapes.find((x) => x.element.id === id);
      expect(s.x).toBeGreaterThan(frame.x);
      expect(s.x + s.width).toBeLessThan(frame.x + frame.width);
      expect(s.y).toBeGreaterThan(frame.y);
    }
    expect(doc.elements.find((e) => e.id === group).label).toBe("Approval");
    doc = await edit(doc, {
      type: "update",
      id: gateway.id,
      field: "group",
      value: "",
    });
    doc = await edit(doc, {
      type: "update",
      id: review.id,
      field: "group",
      value: "",
    });
    expect(doc.elements.some((e) => e.id === group)).toBe(false);
  });
});
