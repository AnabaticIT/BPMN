import { it } from "vitest";
import { writeFileSync, mkdirSync } from "node:fs";
import { structured } from "./structured";
it("make", async () => {
  mkdirSync("audit/structured", { recursive: true });
  for (let s = 1; s <= 30; s++)
    writeFileSync(
      `audit/structured/s-${String(s).padStart(2, "0")}.bpmn`,
      await structured(s * 7919, { size: 8 + (s % 4) * 5, lanes: 1 + (s % 4) }),
    );
});
