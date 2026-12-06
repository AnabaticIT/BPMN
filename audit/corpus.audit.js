import { it } from "vitest";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { parseXML, serialize } from "../src/domain/model";
import { layout } from "../src/domain/layout";
import { metrics, score } from "./metrics";
it("corpus", async () => {
  const dir = process.env.CORPUS || "audit/corpus";
  mkdirSync("audit/out", { recursive: true });
  const rows = [];
  for (const f of readdirSync(dir)
    .filter((f) => f.endsWith(".bpmn"))
    .sort()) {
    const t = Date.now();
    let m, error;
    try {
      const d = await parseXML(readFileSync(`${dir}/${f}`, "utf8"));
      m = metrics(layout(d));
      if (process.env.OUTXML)
        writeFileSync(`${process.env.OUTXML}/${f}`, await serialize(d));
    } catch (e) {
      error = e.message;
    }
    rows.push(
      m
        ? {
            f,
            ms: Date.now() - t,
            score: score(m),
            overlaps: m.overlaps.length,
            labelHits: m.labelHits.length,
            thru: m.edgeThroughShape.length,
            nonOrth: m.nonOrthogonal,
            crossings: m.crossings,
            colinear: m.colinear,
            bends: m.bends,
            w: m.width,
            h: m.height,
            area: (m.width * m.height) / 1e6,
          }
        : { f, error },
    );
  }
  const sum = (k) => rows.reduce((a, r) => a + (r[k] || 0), 0);
  const total = Object.fromEntries(
    [
      "score",
      "overlaps",
      "labelHits",
      "thru",
      "nonOrth",
      "crossings",
      "colinear",
      "bends",
      "w",
      "h",
      "area",
      "ms",
    ].map((k) => [k, +sum(k).toFixed(1)]),
  );
  total.errors = rows.filter((r) => r.error).length;
  writeFileSync(
    process.env.REPORT || "audit/out/corpus.json",
    JSON.stringify({ total, rows }, null, 1),
  );
});
