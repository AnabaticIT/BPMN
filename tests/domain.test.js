import { describe, it, expect } from "vitest";
import { template } from "../src/domain/templates";
import { parseXML, find, is, processes, walk } from "../src/domain/model";
import { processDocument } from "../src/domain/engine";
import { layout } from "../src/domain/layout";
import { sequenceError } from "../src/domain/rules";

describe("BPMN document and constrained editing", () => {
  it("creates a standard XML collaboration with lanes and a routed loop", async () => {
    const doc = await processDocument(await template());
    expect(doc.counts).toEqual({ lanes: 3, steps: 7 });
    expect(doc.issues.filter((i) => i.severity === "error")).toEqual([]);
    expect(doc.xml).toContain("bpmndi:BPMNDiagram");
    const d = await parseXML(doc.xml);
    const g = layout(d);
    for (const c of g.connections)
      for (let i = 1; i < c.points.length; i++)
        expect(
          c.points[i].x === c.points[i - 1].x ||
            c.points[i].y === c.points[i - 1].y,
        ).toBe(true);
  });
  it("inserts into a connection atomically and round-trips lane membership", async () => {
    const doc = await processDocument(await template());
    const flow = doc.elements.find((e) => e.kind === "SequenceFlow");
    const result = await processDocument(doc.xml, {
      type: "add",
      kind: "Task",
      id: flow.id,
    });
    expect(result.counts.steps).toBe(8);
    expect(result.issues).toEqual([]);
    const d = await parseXML(result.xml),
      inserted = find(d, result.selectedId);
    expect(inserted.incoming).toHaveLength(1);
    expect(inserted.outgoing).toHaveLength(1);
    expect(
      walk(d).some((e) => is(e, "Lane") && e.flowNodeRef.includes(inserted)),
    ).toBe(true);
  });
  it("automatically lays out a new branch and retains conditional semantics", async () => {
    const doc = await processDocument(await template());
    const gateway = doc.elements.find((e) => e.isGateway);
    const result = await processDocument(doc.xml, {
      type: "branch",
      id: gateway.id,
    });
    expect(result.counts.steps).toBe(8);
    expect(result.issues.filter((i) => i.severity === "error")).toEqual([]);
  });
  it("rejects cross-pool sequence flows but permits message flow between activities", async () => {
    let doc = await processDocument(await template());
    const firstTask = doc.elements.find((e) => e.isTask);
    doc = await processDocument(doc.xml, { type: "add", kind: "Participant" });
    const pool = doc.selectedId;
    doc = await processDocument(doc.xml, {
      type: "add",
      kind: "Task",
      id: pool,
    });
    const secondTask = doc.selectedId;
    await expect(
      processDocument(doc.xml, {
        type: "connect",
        id: firstTask.id,
        target: secondTask,
      }),
    ).rejects.toThrow("boundaries");
    const result = await processDocument(doc.xml, {
      type: "connect",
      connection: "message",
      id: firstTask.id,
      target: secondTask,
    });
    expect(result.elements.some((e) => e.kind === "MessageFlow")).toBe(true);
  });
  it("keeps long labels and parallel branches free of node overlaps", async () => {
    let doc = await processDocument(await template());
    const task = doc.elements.find((e) => e.isTask);
    doc = await processDocument(doc.xml, {
      type: "update",
      id: task.id,
      field: "name",
      value:
        "Verify all purchasing documentation and receive confirmation from the regional finance department",
    });
    const d = await parseXML(doc.xml),
      g = layout(d);
    const nodes = g.shapes.filter((s) => is(s.element, "FlowNode"));
    for (let i = 0; i < nodes.length; i++)
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i],
          b = nodes[j];
        expect(
          a.x < b.x + b.width &&
            a.x + a.width > b.x &&
            a.y < b.y + b.height &&
            a.y + a.height > b.y,
        ).toBe(false);
      }
  });
  it("removes a step with every reference and reconnects the process", async () => {
    const doc = await processDocument(await template());
    const task = doc.elements.find((e) => e.name === "Submit request");
    const result = await processDocument(doc.xml, {
      type: "delete",
      id: task.id,
    });
    expect(result.xml).not.toContain(task.id);
    expect(result.counts.steps).toBe(6);
    expect(result.issues.filter((i) => i.severity === "error")).toEqual([]);
  });
  it("lays out expanded subprocess contents in their own legal scope", async () => {
    const doc = await processDocument(await template());
    const result = await processDocument(doc.xml, {
      type: "add",
      kind: "SubProcess",
      id: doc.elements.find((e) => e.isTask).id,
    });
    const d = await parseXML(result.xml),
      sub = find(d, result.selectedId);
    expect(sub.flowElements.filter((e) => is(e, "FlowNode"))).toHaveLength(2);
    const external = processes(d)[0].flowElements.find((e) =>
      is(e, "StartEvent"),
    );
    expect(sequenceError(external, sub.flowElements[0])).toContain(
      "boundaries",
    );
    expect(result.issues.filter((i) => i.severity === "error")).toEqual([]);
  });
  it("rejects malformed imports without exposing XML entity resolution", async () => {
    await expect(
      parseXML('<!DOCTYPE x [<!ENTITY x SYSTEM "file:///etc/passwd">]><x/>'),
    ).rejects.toThrow("entity");
    await expect(parseXML("<invalid/>")).rejects.toThrow();
  });
  it("preserves default-branch semantics when inserting a task", async () => {
    const initial = await processDocument(await template());
    const flow = initial.elements.find((e) => e.default);
    const result = await processDocument(initial.xml, {
      type: "add",
      kind: "Task",
      id: flow.id,
    });
    const d = await parseXML(result.xml);
    const inserted = find(d, result.selectedId);
    expect(inserted.incoming[0].sourceRef.default).toBe(inserted.incoming[0]);
    expect(result.issues).toEqual([]);
  });
  it("reserves boundary-event space and routes the handler away from its host", async () => {
    let doc = await processDocument(await template());
    doc = await processDocument(doc.xml, {
      type: "add",
      kind: "BoundaryEvent",
      id: doc.elements.find((e) => e.isTask).id,
    });
    const boundaryId = doc.selectedId;
    doc = await processDocument(doc.xml, {
      type: "add",
      kind: "Task",
      id: boundaryId,
    });
    const d = await parseXML(doc.xml),
      b = find(d, boundaryId),
      geometry = layout(d);
    expect(b.attachedToRef).toBeTruthy();
    expect(b.eventDefinitions[0].timeDuration.body).toBe("PT1H");
    const handler = geometry.connections.find((c) => c.element.sourceRef === b);
    expect(handler.points[1].y).toBeGreaterThan(handler.points[0].y);
  });
  it("places data and annotations near their owner without illegal lane references", async () => {
    let doc = await processDocument(await template());
    const owner = doc.elements.find((e) => e.isTask).id;
    doc = await processDocument(doc.xml, {
      type: "add",
      kind: "DataObjectReference",
      id: owner,
    });
    doc = await processDocument(doc.xml, {
      type: "add",
      kind: "TextAnnotation",
      id: owner,
    });
    expect(doc.issues.filter((i) => i.severity === "error")).toEqual([]);
    const d = await parseXML(doc.xml);
    for (const lane of walk(d).filter((e) => is(e, "Lane")))
      expect(lane.flowNodeRef.every((n) => is(n, "FlowNode"))).toBe(true);
  });
  it("packs repeated branches and avoids routing through unrelated nodes", async () => {
    let doc = await processDocument(await template());
    const gateway = doc.elements.find((e) => e.isGateway).id;
    for (let i = 0; i < 5; i++)
      doc = await processDocument(doc.xml, { type: "branch", id: gateway });
    expect(doc.issues.filter((i) => i.severity === "error")).toEqual([]);
    const geometry = layout(await parseXML(doc.xml));
    for (const edge of geometry.connections)
      for (let i = 1; i < edge.points.length; i++) {
        const a = edge.points[i - 1],
          b = edge.points[i];
        for (const s of geometry.shapes.filter(
          (s) =>
            is(s.element, "FlowNode") &&
            s.element !== edge.element.sourceRef &&
            s.element !== edge.element.targetRef,
        )) {
          const crossing =
            a.x === b.x
              ? a.x > s.x &&
                a.x < s.x + s.width &&
                Math.max(a.y, b.y) > s.y &&
                Math.min(a.y, b.y) < s.y + s.height
              : a.y > s.y &&
                a.y < s.y + s.height &&
                Math.max(a.x, b.x) > s.x &&
                Math.min(a.x, b.x) < s.x + s.width;
          expect(
            crossing,
            `route ${edge.element.id} intersects ${s.element.id}`,
          ).toBe(false);
        }
      }
    for (const s of geometry.shapes)
      for (const coordinate of [s.x, s.y]) expect(coordinate % 10).toBe(0);
  });
  it("retains a branch condition when deleting the only step on that branch", async () => {
    let doc = await processDocument(await template());
    const gateway = doc.elements.find((e) => e.isGateway).id;
    const step = doc.elements.find((e) => e.name === "Issue purchase order").id;
    doc = await processDocument(doc.xml, { type: "delete", id: step });
    expect(doc.issues.filter((i) => i.severity === "error")).toEqual([]);
    const d = await parseXML(doc.xml);
    const branch = find(d, gateway).outgoing.find((f) =>
      is(f.targetRef, "EndEvent"),
    );
    expect(branch.conditionExpression.body).toBe("approved = true");
    expect(doc.xml).not.toContain(step);
  });
  it("creates standard root references for typed signal and error events", async () => {
    let doc = await processDocument(await template());
    const end = doc.elements.find((e) => e.kind === "EndEvent").id;
    doc = await processDocument(doc.xml, {
      type: "update",
      id: end,
      field: "event",
      value: "Signal",
    });
    let d = await parseXML(doc.xml);
    expect(find(d, end).eventDefinitions[0].signalRef.$type).toBe(
      "bpmn:Signal",
    );
    doc = await processDocument(doc.xml, {
      type: "update",
      id: end,
      field: "event",
      value: "Error",
    });
    d = await parseXML(doc.xml);
    expect(find(d, end).eventDefinitions[0].errorRef.errorCode).toBe("ERROR");
    expect(doc.issues.filter((i) => i.severity === "error")).toEqual([]);
  });
});
