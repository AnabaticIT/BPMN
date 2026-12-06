import { it } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { parseXML } from "../src/domain/model";
import { layout } from "../src/domain/layout";
it("debug", async () => { globalThis.LAYOUT_DEBUG = [];
  try { layout(await parseXML(readFileSync(process.env.F, "utf8"))); writeFileSync("audit/out/debug.txt", "ok"); }
  catch (e) { writeFileSync("audit/out/debug.txt", globalThis.LAYOUT_DEBUG.join("\n") + "\n" + e.stack); }
});
