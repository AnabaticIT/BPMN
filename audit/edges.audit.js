import { it } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { parseXML } from "../src/domain/model";
import { layout } from "../src/domain/layout";
it("edges", async () => {
  const g = layout(await parseXML(readFileSync(process.env.F, "utf8")));
  const name = (e) => e.name || e.id;
  writeFileSync("audit/out/edges.txt", g.connections.map((c) => `${name(c.element.sourceRef)} -> ${name(c.element.targetRef)}: ${c.points.map((p) => p.x + "," + p.y).join(" ")}`).join("\n") + "\n\n" + g.shapes.filter(s=>s.element.$instanceOf("bpmn:FlowNode")).map((s) => `${name(s.element)} ${s.x},${s.y} ${s.width}x${s.height}`).join("\n"));
});
