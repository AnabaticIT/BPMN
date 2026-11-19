import { makeRouter } from "../src/domain/router";
import { describe, it, expect } from "vitest";
import { template } from "../src/domain/templates";
import { parseXML } from "../src/domain/model";
import { layout } from "../src/domain/layout";
async function example() {
  return layout(await parseXML(await template()));
}
const centerX = (r) => r.x + r.width / 2;
const centerY = (r) => r.y + r.height / 2;
const sideCenters = (r) => [
  { x: r.x, y: centerY(r) },
  { x: r.x + r.width, y: centerY(r) },
  { x: centerX(r), y: r.y },
  { x: centerX(r), y: r.y + r.height },
];
describe("centered connectors and compact revision loops", () => {
  it("aligns the revision task over its review target, with a straight bottom-to-top return", async () => {
    const g = await example(),
      review = g.shapes.find((s) => s.element.name === "Review request"),
      revise = g.shapes.find((s) => s.element.name === "Revise request");
    expect(centerX(revise)).toBe(centerX(review));
    const returnFlow = g.connections.find(
      (e) =>
        e.element.sourceRef === revise.element &&
        e.element.targetRef === review.element,
    );
    expect(returnFlow.points).toEqual([
      { x: centerX(revise), y: revise.y + revise.height },
      { x: centerX(review), y: review.y },
    ]);
    const branch = g.connections.find(
      (e) => e.element.targetRef === revise.element,
    );
    expect(branch.points.at(-1)).toEqual({
      x: revise.x + revise.width,
      y: centerY(revise),
    });
  });
  it("attaches every example connection at a side center without off-center offsets", async () => {
    const g = await example();
    for (const e of g.connections) {
      const source = g.shapes.find((s) => s.element === e.element.sourceRef),
        target = g.shapes.find((s) => s.element === e.element.targetRef);
      expect(sideCenters(source)).toContainEqual(e.points[0]);
      expect(sideCenters(target)).toContainEqual(e.points.at(-1));
    }
  });
  it("keeps aligned forward steps connected by a single straight segment", async () => {
    const g = await example();
    for (const [source, target] of [
      ["Request received", "Submit request"],
      ["Review request", "Approved?"],
      ["Issue purchase order", "Order placed"],
    ]) {
      const edge = g.connections.find(
        (e) =>
          e.element.sourceRef.name === source &&
          e.element.targetRef.name === target,
      );
      expect(edge.points).toHaveLength(2);
      expect(edge.points[0].y).toBe(edge.points[1].y);
    }
  });
});

it("keeps an unobstructed vertical connection straight", () => {
  const a = { x: 100, y: 100, width: 140, height: 80 },
    b = { x: 100, y: 340, width: 140, height: 80 };
  expect(
    makeRouter([a, b], { x: 0, y: 0, width: 600, height: 600 })(a, b),
  ).toEqual([
    { x: 170, y: 180 },
    { x: 170, y: 340 },
  ]);
});
