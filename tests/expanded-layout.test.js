import { expect, it } from "vitest";
import { layout } from "../src/domain/layout";
import { is, walk, parseXML, serialize, allLanes } from "../src/domain/model";
import { intersects } from "../src/domain/router";
import { expandedProcess } from "./fixtures/expanded-process";

const cx = (s) => s.x + s.width / 2,
  cy = (s) => s.y + s.height / 2;
function assertGeometry(d, g) {
  const byElement = new Map(g.shapes.map((s) => [s.element, s]));
  const nodes = g.shapes.filter((s) => is(s.element, "FlowNode"));
  for (const s of nodes) {
    expect(s.x % 10).toBe(0);
    expect(s.y % 10).toBe(0);
    if (is(s.element.$parent, "SubProcess")) {
      const parent = byElement.get(s.element.$parent);
      expect(s.x).toBeGreaterThanOrEqual(parent.x);
      expect(s.y).toBeGreaterThanOrEqual(parent.y + 40);
      expect(s.x + s.width).toBeLessThanOrEqual(parent.x + parent.width);
      expect(s.y + s.height).toBeLessThanOrEqual(parent.y + parent.height);
    }
    // Gateway labels sit to the lower left, leaving the top and bottom
    // faces free for branches, and so does the label of an event with a
    // straight line down to a step in its column; other labels are
    // centered below.
    const below = [
      ...(s.element.outgoing || []),
      ...(s.element.incoming || []),
    ].some((e) => {
      const o = byElement.get(
        e.targetRef === s.element ? e.sourceRef : e.targetRef,
      );
      return o && cx(o) === cx(s) && o.y > s.y;
    });
    if (s.label && (s.element.$type.endsWith("Gateway") || below)) {
      expect(s.label.x + s.label.width).toBe(cx(s) - 20);
      expect(s.label.y).toBe(cy(s) + 20);
    } else if (s.label) expect(s.label.x + s.label.width / 2).toBe(cx(s));
    for (const other of nodes) {
      if (other === s || s.element.$parent !== other.element.$parent) continue;
      expect(intersects(s, other), "siblings overlap").toBe(false);
    }
  }
  const segments = [];
  for (const edge of g.connections) {
    const source = byElement.get(edge.element.sourceRef),
      target = byElement.get(edge.element.targetRef);
    const dividers = allLanes(edge.element.$parent).flatMap((lane) => {
      const bounds = byElement.get(lane);
      return bounds ? [bounds.y, bounds.y + bounds.height] : [];
    });
    for (const [shape, p] of [
      [source, edge.points[0]],
      [target, edge.points.at(-1)],
    ]) {
      expect([
        { x: shape.x, y: cy(shape) },
        { x: shape.x + shape.width, y: cy(shape) },
        { x: cx(shape), y: shape.y },
        { x: cx(shape), y: shape.y + shape.height },
      ]).toContainEqual(p);
    }
    for (let i = 1; i < edge.points.length; i++) {
      const a = edge.points[i - 1],
        b = edge.points[i];
      expect(a.x === b.x || a.y === b.y).toBe(true);
      if (a.y === b.y)
        for (const divider of dividers)
          expect(
            Math.abs(a.y - divider),
            "a line follows a lane divider",
          ).toBeGreaterThan(10);
      segments.push({ a, b, edge });
      for (const shape of nodes.filter(
        (s) =>
          s !== source &&
          s !== target &&
          s.element.$parent === edge.element.$parent,
      )) {
        const hit =
          a.x === b.x
            ? a.x > shape.x &&
              a.x < shape.x + shape.width &&
              Math.max(a.y, b.y) > shape.y &&
              Math.min(a.y, b.y) < shape.y + shape.height
            : a.y > shape.y &&
              a.y < shape.y + shape.height &&
              Math.max(a.x, b.x) > shape.x &&
              Math.min(a.x, b.x) < shape.x + shape.width;
        expect(hit, "a connection crosses a sibling body").toBe(false);
      }
    }
    // An unbranching run belongs on one baseline, even off the primary path.
    const sourceLane = allLanes(source.element.$parent).find((l) =>
      l.flowNodeRef?.includes(source.element),
    );
    const targetLane = allLanes(target.element.$parent).find((l) =>
      l.flowNodeRef?.includes(target.element),
    );
    if (
      sourceLane === targetLane &&
      source.element.outgoing?.length === 1 &&
      target.element.incoming?.length === 1 &&
      source.x < target.x
    ) {
      expect(cy(source)).toBe(cy(target));
      expect(edge.points).toHaveLength(2);
    }
    if (edge.label) {
      const label = edge.label;
      for (const divider of dividers)
        expect(
          divider >= label.y - 5 && divider <= label.y + label.height + 5,
          "a label straddles a lane divider",
        ).toBe(false);
      const scope = byElement.get(edge.element.$parent);
      if (scope) expect(label.y).toBeGreaterThanOrEqual(scope.y + 50);
      for (const other of g.connections.filter(
        (c) => c.element.$parent === edge.element.$parent,
      ))
        for (let i = 1; i < other.points.length; i++) {
          const a = other.points[i - 1],
            b = other.points[i];
          const hit =
            a.x === b.x
              ? a.x >= label.x &&
                a.x <= label.x + label.width &&
                Math.max(a.y, b.y) >= label.y &&
                Math.min(a.y, b.y) <= label.y + label.height
              : a.y >= label.y &&
                a.y <= label.y + label.height &&
                Math.max(a.x, b.x) >= label.x &&
                Math.min(a.x, b.x) <= label.x + label.width;
          expect(hit, "a label overlaps a connector").toBe(false);
        }
    }
  }
  for (let i = 0; i < segments.length; i++)
    for (let j = i + 1; j < segments.length; j++) {
      const p = segments[i],
        q = segments[j];
      if (
        p.edge === q.edge ||
        p.edge.element.$parent !== q.edge.element.$parent
      )
        continue;
      const axis =
        p.a.y === p.b.y && p.a.y === q.a.y && q.a.y === q.b.y
          ? "x"
          : p.a.x === p.b.x && p.a.x === q.a.x && q.a.x === q.b.x
            ? "y"
            : null;
      if (!axis) continue;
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
          "opposing overlapping routes",
        ).toBeGreaterThan(0);
    }
}
function semantics(d) {
  return walk(d).map((e) => ({
    id: e.id,
    type: e.$type,
    parent: e.$parent?.id,
    name: e.name,
    source: e.sourceRef?.id,
    target: e.targetRef?.id,
    condition: e.conditionExpression?.body,
    default: e.default?.id,
    members: e.flowNodeRef?.map((n) => n.id),
  }));
}
it("aligns and contains the complete nested graph without altering its process", async () => {
  const d = expandedProcess(),
    before = semantics(d),
    g = layout(d);
  expect(walk(d).filter((e) => is(e, "FlowNode"))).toHaveLength(136);
  expect(g.connections).toHaveLength(159);
  assertGeometry(d, g);
  expect(semantics(d)).toEqual(before);
  const imported = await parseXML(await serialize(d));
  assertGeometry(imported, layout(imported));
  expect(semantics(imported)).toEqual(before);
}, 30000);

it("keeps a straightforward subprocess compact beside a complex sibling", async () => {
  const d = expandedProcess(),
    small = walk(d).find((e) => is(e, "SubProcess"));
  const geometry = layout(d);
  const combined = geometry.shapes.find((s) => s.element === small);
  // A separate process with the same children should get the same internal
  // geometry: routing retries in a sibling may not inflate this scope.
  const xml = await serialize(d),
    copy = await parseXML(xml);
  const parent = copy.rootElements.find((e) => is(e, "Process"));
  const standalone = walk(copy).find((e) => e.id === small.id);
  parent.flowElements = standalone.flowElements;
  parent.laneSets = standalone.laneSets;
  for (const e of parent.flowElements) e.$parent = parent;
  for (const e of parent.laneSets) e.$parent = parent;
  const isolated = layout(copy);
  const node = small.flowElements.find((e) => is(e, "StartEvent"));
  const inside = geometry.shapes.find((s) => s.element.id === node.id),
    outside = isolated.shapes.find((s) => s.element.id === node.id);
  // The expanded-container title accounts for the only vertical offset.
  expect(inside.y - combined.y - outside.y + 60).toBe(40);
  const combinedEnd = geometry.shapes.find(
    (s) =>
      s.element.id === small.flowElements.find((e) => is(e, "EndEvent")).id,
  );
  const isolatedEnd = isolated.shapes.find(
    (s) => s.element.id === combinedEnd.element.id,
  );
  expect(combinedEnd.x - inside.x).toBe(isolatedEnd.x - outside.x);
}, 30000);
