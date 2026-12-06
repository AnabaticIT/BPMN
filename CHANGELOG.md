# Changelog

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
