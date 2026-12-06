import { it } from "vitest";
import { writeFileSync } from "node:fs";
import { parseXML } from "../src/domain/model";
import { layout } from "../src/domain/layout";
import { template } from "../src/domain/templates";
it("tpl", async () => {
  const g = layout(await parseXML(await template()));
  writeFileSync("audit/out/tpl.txt", g.shapes.map((s) => `${s.element.name || s.element.id} ${s.x},${s.y} ${s.width}x${s.height}` + (s.label ? ` L ${s.label.x},${s.label.y} ${s.label.width}x${s.label.height}` : "")).join("\n") + "\n" + g.connections.map((c) => `${c.element.sourceRef.name}->${c.element.targetRef.name}: ${c.points.map((p) => p.x + "," + p.y).join(" ")}` + (c.label ? ` L ${c.label.x},${c.label.y}` : "")).join("\n"));
});
