# Layout audit

Tools for measuring automatic layout quality on generated diagrams. They are for development only and are not part of the app build or the test suite.

`metrics.js` scores a finished layout: shape overlaps, labels hitting shapes or routes, connections passing through shapes, line crossings, colinear overlapping segments, bends, and total area. Lower is better on every measure.

There are two generated corpora:

- `generate.js` builds diagrams through random editor actions (insert, branch, loop, lanes, subprocesses, boundary events), the way a person would.
- `structured.js` builds block-structured processes with nested splits and joins, loops and several lanes.

## Commands

```sh
npm run audit                 # 40 random-edit diagrams -> audit/out/report.json and audit/out/seed-*.bpmn
npm run audit:structured      # write 30 structured diagrams to audit/structured
CORPUS=audit/structured REPORT=audit/out/structured.json npm run audit:corpus
```

`audit:corpus` lays out every `.bpmn` file in `CORPUS` (default `audit/corpus`) and writes per-file metrics and totals to `REPORT` (default `audit/out/corpus.json`). Set `OUTXML` to a folder to also save the laid-out XML.

To compare two versions of the engine, run `audit:corpus` on the same corpus from each checkout and compare the `total` objects.

## Screenshots

With `npm run dev -- --port 5199` running, render laid-out files from `audit/out` to PNG:

```sh
node audit/shot.mjs 5199 seed-1.bpmn seed-2.bpmn
```

Set `CHROMIUM_PATH` if Playwright's own Chromium is not installed.
