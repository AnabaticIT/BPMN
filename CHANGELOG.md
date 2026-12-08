# Changelog

## Unreleased

### Automatic layout

- Gateway labels sit at the lower left of the diamond, so branches can leave from the bottom.
- Every step sits right after the step before it. A rework step that leads back to a much earlier step stays beside its decision instead of dropping under the earlier step at the end of a long line. Short rework runs that end next to their decision still run back under the step they revisit.
- Branches take the nearest free row below their split, nested branches sit nearest their own split, and a row is used only if the line into the step is clear.
- Loops and skip-ahead lines run over the top through a channel with room for each line.
- Lines can turn straight into a step's face, which removes small jogs near targets.
- Steps in one column share one vertical center line across rows and lanes, and every pair of neighbouring columns is the same distance apart.
- A gateway's first branch to a lower row sits straight under the gateway.
- When the next step is in another lane, it sits straight above or below the step before it, joined by one vertical line, as long as no other step would sit on that line.
- An event joined by a straight vertical line keeps its label at the lower left, off the line.
- A return to a step on a lower or higher row comes around into the step's right side when nothing else uses it.
- A line that drops beside a step and turns into it drops in the middle of the gap before the step.
- Task boxes grow wider and taller to fit their names in the editor's font, so text no longer spills outside the box.

## 1.0.0 (2026-12-06)

First public release.

### Editor

- Browser-only BPMN 2.0 editor for processes and collaborations. Diagrams are stored in the browser's local storage; there is no server or account.
- Semantic editing only: select a step and add the next element, insert into a connection, add branches, connect to legal targets. The app owns all geometry.
- Import and export of standard BPMN 2.0 XML with diagram interchange, plus SVG and PNG export.
- Validation panel with structural errors and modeling suggestions, using bpmnlint plus profile checks.
- 50-step undo and redo, local diagram library, narrow-screen layout.

### Elements

- Tasks (all standard types), call activities, expanded subprocesses, event subprocesses, transactions and ad-hoc subprocesses.
- Loop, parallel multi-instance and sequential multi-instance markers.
- Start, end, intermediate catch, intermediate throw and boundary events, interrupting and non-interrupting, with message, timer, signal, conditional, error, escalation, cancel, compensation, link and terminate definitions where BPMN allows them.
- Exclusive, parallel, inclusive, complex and event-based gateways, with conditions and default flows.
- Pools, lanes, message flows, data objects, data stores, data input and output associations, text annotations and groups.
- Paired link events and compensation handlers are created and kept consistent automatically.

### Automatic layout

- Lane-aware layered placement: back-edge detection, longest-path ranking, branch-ordered tracks and a column solver that keeps short paths short when another lane has a long one.
- Return loops are placed under or over the step they revisit.
- Pools in a collaboration share one width. Labels for connections, events, gateways and message flows are placed by a candidate search that avoids shapes and routes.
- Orthogonal grid router with planned ports, endpoint reservations and a relaxed fallback before an edit is rejected.
- Development audit tools in `audit/` measure overlaps, crossings, bends and area on generated diagrams.
