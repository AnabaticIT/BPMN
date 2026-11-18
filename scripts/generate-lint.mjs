import fs from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { build } from "esbuild";
const require = createRequire(import.meta.url);
const compile = require("bpmnlint/lib/support/compile-config");
const config = {
  extends: ["bpmnlint:correctness"],
  rules: {
    "conditional-flows": "error",
    "single-event-definition": "error",
    "label-required": "warn",
    "start-event-required": "warn",
    "end-event-required": "warn",
    "no-disconnected": "warn",
    "superfluous-gateway": "warn",
  },
};
const source = await compile(config);
await fs.mkdir("src/generated", { recursive: true });
await build({
  stdin: {
    contents: `${source}\nimport Linter from 'bpmnlint/lib/linter'; export { Linter };`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  format: "esm",
  platform: "browser",
  outfile: "src/generated/lint.js",
  minify: true,
  plugins: [
    {
      name: "rules",
      setup(b) {
        b.onResolve({ filter: /^bpmnlint\/rules\// }, (args) => ({
          path: path.join(process.cwd(), "node_modules", `${args.path}.js`),
        }));
      },
    },
  ],
});
