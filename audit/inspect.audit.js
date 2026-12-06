import { it } from "vitest";
import { readFileSync } from "node:fs";
import { parseXML } from "../src/domain/model";
import { layout } from "../src/domain/layout";
import { appendFileSync, writeFileSync as w } from "node:fs";
const log = (...a) => appendFileSync("audit/out/inspect.txt", a.join(" ") + "\n");
it("inspect", async () => { w("audit/out/inspect.txt", "");
  const f = process.env.F;
  const t = Date.now();
  const g = layout(await parseXML(readFileSync(f, "utf8")));
  log("layout ms", Date.now() - t);
  const segs = g.connections.flatMap((c) => c.points.slice(1).map((p, i) => ({ a: c.points[i], b: p, id: c.element.id, src: c.element.sourceRef.id, tgt: c.element.targetRef.id })));
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    const s = segs[i], t2 = segs[j]; if (s.id === t2.id) continue;
    const hz = s.a.y === s.b.y && t2.a.y === t2.b.y && s.a.y === t2.a.y && Math.min(Math.max(s.a.x, s.b.x), Math.max(t2.a.x, t2.b.x)) > Math.max(Math.min(s.a.x, s.b.x), Math.min(t2.a.x, t2.b.x));
    const vt = s.a.x === s.b.x && t2.a.x === t2.b.x && s.a.x === t2.a.x && Math.min(Math.max(s.a.y, s.b.y), Math.max(t2.a.y, t2.b.y)) > Math.max(Math.min(s.a.y, s.b.y), Math.min(t2.a.y, t2.b.y));
    if (hz || vt) log(s.id, s.src, "->", s.tgt, "|", t2.id, t2.src, "->", t2.tgt, JSON.stringify([s.a, s.b, t2.a, t2.b]));
  }
});
