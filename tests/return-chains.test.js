import { makeRouter } from "../src/domain/router";
import { expect, it } from "vitest";
import { layout } from "../src/domain/layout";
import { create, addFlow, assignLane, allLanes } from "../src/domain/model";
import { returnChain } from "./fixtures/return-chain";
const cx = (s) => s.x + s.width / 2,
  cy = (s) => s.y + s.height / 2;
function invariant(g) {
  const incoming = new Map(),
    outgoing = new Map(),
    segments = [];
  const put = (map, id, p) => {
    if (!map.has(id)) map.set(id, []);
    map.get(id).push(p);
  };
  for (const e of g.connections) {
    put(outgoing, e.element.sourceRef.id, e.points[0]);
    put(incoming, e.element.targetRef.id, e.points.at(-1));
    for (const [id, p] of [
      [e.element.sourceRef.id, e.points[0]],
      [e.element.targetRef.id, e.points.at(-1)],
    ]) {
      const s = g.shapes.find((s) => s.element.id === id);
      expect([
        { x: s.x, y: cy(s) },
        { x: s.x + s.width, y: cy(s) },
        { x: cx(s), y: s.y },
        { x: cx(s), y: s.y + s.height },
      ]).toContainEqual(p);
    }
    for (let i = 1; i < e.points.length; i++)
      segments.push({ a: e.points[i - 1], b: e.points[i], id: e.element.id });
  }
  for (const segment of segments) {
    expect(segment.a.x === segment.b.x || segment.a.y === segment.b.y).toBe(
      true,
    );
    const edge = g.connections.find((e) => e.element.id === segment.id);
    for (const shape of g.shapes.filter(
      (s) =>
        s.element.$instanceOf?.("bpmn:FlowNode") &&
        s.element !== edge.element.sourceRef &&
        s.element !== edge.element.targetRef,
    )) {
      const { a, b } = segment;
      const hits =
        a.x === b.x
          ? a.x > shape.x &&
            a.x < shape.x + shape.width &&
            Math.max(a.y, b.y) > shape.y &&
            Math.min(a.y, b.y) < shape.y + shape.height
          : a.y > shape.y &&
            a.y < shape.y + shape.height &&
            Math.max(a.x, b.x) > shape.x &&
            Math.min(a.x, b.x) < shape.x + shape.width;
      expect(hits, "a connector passes through another object").toBe(false);
    }
  }
  for (const [id, points] of outgoing)
    for (const point of points)
      expect(
        incoming.get(id) || [],
        `opposing arrow stubs at ${id}`,
      ).not.toContainEqual(point);
  for (let i = 0; i < segments.length; i++)
    for (let j = i + 1; j < segments.length; j++) {
      const p = segments[i],
        q = segments[j];
      if (p.id === q.id) continue;
      const horizontal = p.a.y === p.b.y && q.a.y === q.b.y && p.a.y === q.a.y;
      const vertical = p.a.x === p.b.x && q.a.x === q.b.x && p.a.x === q.a.x;
      if (!horizontal && !vertical) continue;
      const axis = horizontal ? "x" : "y";
      const overlap =
        Math.min(
          Math.max(p.a[axis], p.b[axis]),
          Math.max(q.a[axis], q.b[axis]),
        ) -
        Math.max(
          Math.min(p.a[axis], p.b[axis]),
          Math.min(q.a[axis], q.b[axis]),
        );
      if (overlap > 0)
        expect(
          (p.b[axis] - p.a[axis]) * (q.b[axis] - q.a[axis]),
          "opposing overlapping segments",
        ).toBeGreaterThan(0);
    }
}
it("reproduces the submitted multi-task example and groups the return run and gives its return a separate top entry", async () => {
  const f = await returnChain(),
    g = layout(f.definitions);
  const source = g.shapes.find((s) => s.element === f.terminal),
    target = g.shapes.find((s) => s.element === f.review);
  const revise = g.shapes.find((s) => s.element === f.revise);
  expect(revise.x - (source.x + source.width)).toBe(70);
  expect(cy(source)).toBe(cy(revise));
  const route = g.connections.find(
    (e) => e.element.sourceRef === f.terminal,
  ).points;
  expect(route[0]).toEqual({ x: source.x, y: cy(source) });
  expect(route.at(-1)).toEqual({ x: cx(target), y: target.y });
  invariant(g);
});
it.each(["Requester", "Approver", "Finance"])(
  "keeps multi-step loops in %s from opposing their own forward arrows",
  async (returnLane) => {
    for (let forward = 0; forward <= 3; forward++)
      for (let returning = 1; returning <= 4; returning++) {
        const f = await returnChain({
          forward,
          returning,
          returnLane,
          reversed: returning % 2 === 0,
        });
        invariant(layout(f.definitions));
      }
  },
  30000,
);
it("does not depend on XML element order", async () => {
  const f = await returnChain({ returning: 3, reversed: true }),
    g = layout(f.definitions);
  invariant(g);
  const terminal = g.shapes.find((s) => s.element === f.terminal);
  const previous = g.shapes.find(
    (s) => s.element === f.terminal.incoming[0].sourceRef,
  );
  expect(previous.x - (terminal.x + terminal.width)).toBe(70);
  expect(cy(previous)).toBe(cy(terminal));
});

it("keeps independent return branches from opposing their shared review target", async () => {
  const f = await returnChain(),
    process = f.review.$parent;
  const gateway = process.flowElements.find((e) => e.name === "Approved?");
  const second = create("Task", { name: "Second revision" }, process);
  process.flowElements.push(second);
  assignLane(
    second,
    allLanes(process).find((l) => l.name === "Finance"),
  );
  addFlow(process, gateway, second);
  addFlow(process, second, f.review);
  invariant(layout(f.definitions));
});

it("respects already routed sequence-flow faces when adding a cross-pool message", () => {
  const review = { x: 200, y: 100, width: 140, height: 80 },
    next = { x: 500, y: 100, width: 140, height: 80 },
    sender = { x: 500, y: 400, width: 140, height: 80 };
  const existing = {
    source: review,
    target: next,
    points: [
      { x: 340, y: 140 },
      { x: 500, y: 140 },
    ],
  };
  const route = makeRouter(
    [review, next, sender],
    { x: 0, y: 0, width: 900, height: 800 },
    [{ source: sender, target: review }],
    [existing],
  );
  const message = route(sender, review);
  expect(message.at(-1)).not.toEqual(existing.points[0]);
});

it("closes gaps caused by a wider forward task in another lane", async () => {
  const f = await returnChain();
  f.review.$parent.flowElements.find((e) => e.name === "Forward 1").name =
    "LongPurchasingAuthorizationReferenceForFinance";
  const g = layout(f.definitions);
  const terminal = g.shapes.find((s) => s.element === f.terminal),
    revise = g.shapes.find((s) => s.element === f.revise);
  expect(revise.x - (terminal.x + terminal.width)).toBe(70);
  expect(cy(revise)).toBe(cy(terminal));
  invariant(g);
});
