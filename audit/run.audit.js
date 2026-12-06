import { it } from "vitest";
import { writeFileSync, mkdirSync } from "node:fs";
import { parseXML } from "../src/domain/model";
import { layout } from "../src/domain/layout";
import { randomDiagram } from "./generate";
import { metrics, score } from "./metrics";
const N = +(process.env.AUDIT_N || 40);
it("audit", async () => {
  const OUT = process.env.AUDIT_OUT || "audit/out";
  mkdirSync(OUT, { recursive: true });
  const rows = [];
  for (let seed = 1; seed <= N; seed++) {
    const t = Date.now();
    const d = await randomDiagram(seed, +(process.env.AUDIT_STEPS || 25));
    const g = layout(await parseXML(d.xml));
    const m = metrics(g);
    rows.push({
      seed,
      ms: Date.now() - t,
      score: score(m),
      failures: d.failures.length,
      errors: d.issues.filter((i) => i.severity === "error").length,
      ...m,
      overlaps: m.overlaps.length,
      labelHits: m.labelHits.length,
      edgeThroughShape: m.edgeThroughShape.length,
      emptyBands: m.emptyBands.length,
      detail: {
        overlaps: m.overlaps,
        labelHits: m.labelHits,
        edgeThroughShape: m.edgeThroughShape,
        emptyBands: m.emptyBands,
        failures: d.failures,
      },
    });
    writeFileSync(`${OUT}/seed-${seed}.bpmn`, d.xml);
  }
  writeFileSync(`${OUT}/report.json`, JSON.stringify(rows, null, 1));
  console.table(rows.map(({ detail, ...r }) => r));
});
