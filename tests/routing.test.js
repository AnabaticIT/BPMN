import { expect, it } from "vitest";
import { makeRouter } from "../src/domain/router";
import { layout } from "../src/domain/layout";
import { parseXML } from "../src/domain/model";
import { template } from "../src/domain/templates";

it("keeps unobstructed vertical connections straight", () => {
  const a = { x: 100, y: 100, width: 140, height: 80 },
    b = { x: 100, y: 340, width: 140, height: 80 };
  const route = makeRouter([a, b], { x: 0, y: 0, width: 600, height: 600 });
  expect(route(a, b)).toEqual([
    { x: 170, y: 180 },
    { x: 170, y: 340 },
  ]);
});
it("aligns mixed-size events, tasks and gateways without tiny doglegs", async () => {
  const geometry = layout(await parseXML(await template()));
  for (const [from, to] of [
    ["Request received", "Submit request"],
    ["Review request", "Approved?"],
    ["Issue purchase order", "Order placed"],
  ]) {
    const edge = geometry.connections.find(
      (c) =>
        c.element.sourceRef.name === from && c.element.targetRef.name === to,
    );
    expect(edge.points).toHaveLength(2);
    expect(edge.points[0].y).toBe(edge.points[1].y);
  }
});
it("places a revision step between decision and earlier work, with right-side entry and left-side exit", async () => {
  const d = await parseXML(await template());
  const geometry = layout(d);
  const shape = (name) => geometry.shapes.find((s) => s.element.name === name);
  const revise = shape("Revise request"),
    review = shape("Review request"),
    gateway = shape("Approved?");
  expect(revise.x).toBeGreaterThan(review.x + review.width);
  expect(revise.x + revise.width).toBeLessThan(gateway.x);
  const incoming = geometry.connections.find(
    (c) => c.element.targetRef === revise.element,
  );
  const outgoing = geometry.connections.find(
    (c) => c.element.sourceRef === revise.element,
  );
  expect(incoming.element.sourceRef).toBe(gateway.element);
  expect(incoming.points.at(-1).x).toBe(revise.x + revise.width);
  expect(incoming.points.at(-2).x).toBeGreaterThan(incoming.points.at(-1).x);
  expect(outgoing.element.targetRef).toBe(review.element);
  expect(outgoing.points[0].x).toBe(revise.x);
  expect(outgoing.points[1].x).toBeLessThan(outgoing.points[0].x);
  expect(incoming.points[0].y).toBe(gateway.y);
  expect(outgoing.points.at(-1).y).toBeLessThan(review.y + review.height / 2);
});
