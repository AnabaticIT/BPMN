import { intersects, makeRouter } from "../src/domain/router";
import { expect, it } from "vitest";
import { layout } from "../src/domain/layout";
import {
  create,
  addFlow,
  assignLane,
  allLanes,
  serialize,
  parseXML,
} from "../src/domain/model";
import { returnChain } from "./fixtures/return-chain";
const cx = (s) => s.x + s.width / 2,
  cy = (s) => s.y + s.height / 2;
function invariant(g) {
  const objects = g.shapes.filter((s) =>
    s.element.$instanceOf?.("bpmn:FlowNode"),
  );
  for (let i = 0; i < objects.length; i++)
    for (let j = i + 1; j < objects.length; j++)
      expect(
        intersects(objects[i], objects[j]),
        "objects overlap after compaction",
      ).toBe(false);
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
// The gap between the review and the forward step after it.
function rowGap(g, f) {
  const review = g.shapes.find((s) => s.element === f.review),
    next = g.shapes.find((s) => s.element === f.review.outgoing[0].targetRef);
  return next.x - review.x - review.width;
}
it("groups the return run and aligns its final task over the review for a straight vertical return", async () => {
  // The run ends next to its split, so it runs back under the review.
  const f = await returnChain({ forward: 1 }),
    g = layout(f.definitions);
  const source = g.shapes.find((s) => s.element === f.terminal),
    target = g.shapes.find((s) => s.element === f.review);
  const revise = g.shapes.find((s) => s.element === f.revise);
  // The run uses the same gap as the forward row.
  expect(revise.x - (source.x + source.width)).toBe(rowGap(g, f));
  expect(cy(source)).toBe(cy(revise));
  const route = g.connections.find(
    (e) => e.element.sourceRef === f.terminal,
  ).points;
  expect(route).toEqual([
    { x: cx(source), y: source.y + source.height },
    { x: cx(target), y: target.y },
  ]);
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

it.each(["Requester", "Approver", "Finance"])(
  "reserves real dimensions when compacting mixed-width and taller tasks in %s",
  async (returnLane) => {
    const f = await returnChain({
      forward: 3,
      returning: 3,
      returnGateways: 2,
      returnLane,
      reversed: true,
    });
    const tasks = f.review.$parent.flowElements.filter((e) =>
      e.$instanceOf?.("bpmn:Task"),
    );
    tasks.forEach((e, i) => {
      if (i % 2)
        e.name =
          "PurchasingAuthorizationReference " +
          "check the extended request details ".repeat(5);
    });
    const g = layout(f.definitions);
    expect(g.shapes.some((s) => s.width === 280 && s.height > 80)).toBe(true);
    invariant(g);
  },
);

it("keeps compaction stable through XML reimport without changing flow or lane semantics", async () => {
  const f = await returnChain({
    forward: 3,
    returning: 3,
    returnGateways: 2,
    reversed: true,
  });
  const semantic = (d) => {
    const p = d.rootElements.find((e) => e.$type === "bpmn:Process");
    return {
      flows: p.flowElements
        .filter((e) => e.$type === "bpmn:SequenceFlow")
        .map((e) => ({
          id: e.id,
          source: e.sourceRef.id,
          target: e.targetRef.id,
          name: e.name,
          condition: e.conditionExpression?.body,
        })),
      defaults: p.flowElements
        .filter((e) => e.default)
        .map((e) => [e.id, e.default.id]),
      lanes: allLanes(p).map((l) => [l.id, l.flowNodeRef.map((n) => n.id)]),
    };
  };
  const before = semantic(f.definitions),
    first = layout(f.definitions);
  expect(semantic(f.definitions)).toEqual(before);
  const imported = await parseXML(await serialize(f.definitions)),
    second = layout(imported);
  expect(semantic(imported)).toEqual(before);
  const geometry = (g) => ({
    shapes: g.shapes.map((s) => [s.element.id, s.x, s.y, s.width, s.height]),
    routes: g.connections.map((c) => [c.element.id, c.points]),
  });
  expect(geometry(second)).toEqual(geometry(first));
});

it("keeps wide external labels within their pool after compacting", async () => {
  const f = await returnChain({ returnGateways: 1 });
  f.review.$parent.flowElements.find((e) => e.$type === "bpmn:EndEvent").name =
    "PurchaseOrderCompletionConfirmationReference";
  const g = layout(f.definitions),
    pool = g.shapes.find((s) => s.element.$type === "bpmn:Participant");
  for (const shape of g.shapes.filter((s) => s.label)) {
    expect(shape.label.x).toBeGreaterThanOrEqual(pool.x + 30);
    expect(shape.label.x + shape.label.width).toBeLessThanOrEqual(
      pool.x + pool.width - 20,
    );
    expect(shape.label.y + shape.label.height).toBeLessThanOrEqual(
      pool.y + pool.height,
    );
  }
  invariant(g);
});
it("does not depend on XML element order", async () => {
  const f = await returnChain({ returning: 3, reversed: true }),
    g = layout(f.definitions);
  invariant(g);
  const terminal = g.shapes.find((s) => s.element === f.terminal);
  const previous = g.shapes.find(
    (s) => s.element === f.terminal.incoming[0].sourceRef,
  );
  expect(previous.x - (terminal.x + terminal.width)).toBe(rowGap(g, f));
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

it("keeps steps in a column on one center line when one of them is wider", async () => {
  const f = await returnChain({ forward: 1 });
  const wide = f.review.$parent.flowElements.find(
    (e) => e.name === "Forward 1",
  );
  wide.name = "LongPurchasingAuthorizationReferenceForFinance";
  const g = layout(f.definitions);
  const shape = (node) => g.shapes.find((s) => s.element === node);
  const terminal = shape(f.terminal),
    revise = shape(f.revise),
    review = shape(f.review);
  expect(cx(terminal)).toBe(cx(review));
  expect(cx(revise)).toBe(cx(shape(wide)));
  expect(cy(revise)).toBe(cy(terminal));
  invariant(g);
});

it("compacts the reported return-gateway example without stretching the forward row", async () => {
  const f = await returnChain({ returnGateways: 1 }),
    g = layout(f.definitions);
  const shape = (node) => g.shapes.find((s) => s.element === node);
  const terminal = shape(f.terminal),
    review = shape(f.review),
    revise = shape(f.revise);
  expect(cx(terminal)).toBe(cx(review));
  const gaps = new Set();
  for (const edge of g.connections.filter(
    (e) =>
      e.element.sourceRef.name === "Review request" ||
      e.element.sourceRef.name?.startsWith("Forward"),
  )) {
    const a = shape(edge.element.sourceRef),
      b = shape(edge.element.targetRef);
    expect(edge.points).toHaveLength(2);
    if (a.width === b.width) gaps.add(b.x - a.x - a.width);
  }
  // Neighbouring steps of the same size are the same distance apart.
  expect(gaps.size).toBe(1);
  expect([...gaps][0]).toBeLessThanOrEqual(180);
  expect(
    g.connections.find((e) => e.element.sourceRef === f.terminal).points,
  ).toEqual([
    { x: cx(terminal), y: terminal.y + terminal.height },
    { x: cx(review), y: review.y },
  ]);
  const lanes = g.shapes.filter((s) => s.element.$type === "bpmn:Lane");
  expect(lanes.every((l) => l.height <= 200)).toBe(true);
  invariant(g);
});

it.each(["Requester", "Approver", "Finance"])(
  "compacts forward and backward chains with intervening gateways in %s",
  async (returnLane) => {
    for (let forward = 0; forward <= 4; forward++)
      for (let returning = 0; returning <= 4; returning++)
        for (let returnGateways = 0; returnGateways <= 2; returnGateways++) {
          const f = await returnChain({
            forward,
            returning,
            returnGateways,
            returnLane,
            reversed: (returning + returnGateways) % 2 === 0,
          });
          const g = layout(f.definitions);
          invariant(g);
          const gaps = new Set();
          for (const edge of g.connections.filter(
            (e) =>
              e.element.sourceRef.name === "Review request" ||
              e.element.sourceRef.name?.startsWith("Forward"),
          )) {
            const source = g.shapes.find(
                (s) => s.element === edge.element.sourceRef,
              ),
              target = g.shapes.find(
                (s) => s.element === edge.element.targetRef,
              );
            expect(edge.points).toHaveLength(2);
            // Shapes of one size are one distance apart, gateways included.
            if (source.width === target.width)
              gaps.add(target.x - source.x - source.width);
          }
          expect(gaps.size).toBeLessThanOrEqual(1);
        }
  },
  30000,
);
