# Architecture

## Document pipeline

1. The React shell sends XML and an editing intent to `engine.worker.js`.
2. `model.js` parses it with bpmn-moddle and enforces import limits. Parse warnings, unresolved references and unsupported XML are rejected rather than silently dropping content.
3. `mutations.js` applies the action to a newly parsed document, through the shared profiles and connection guards. Any failure discards the entire attempted edit.
4. Semantic XML is round-tripped before further traversal to rehydrate references and remove unset optional properties. Old DI is removed first so deleted objects cannot leave stale DI references.
5. `layout.js` computes new BPMN DI. `validation.js` runs structural/profile checks and bpmnlint.
6. The worker returns canonical XML, a small inspector projection and diagnostics. The main thread swaps the document, saves it, and imports it into bpmn-js's navigated viewer.

XML is authoritative. The inspector projection and SVG are derived. The viewer has navigation, selection and overlays; it has no shape-movement, resize, free creation, or bendpoint-editing features. Its insertion overlay dispatches the same semantic action as the palette.

## Automatic layout

Each element profile defines its role, legal connection directions, standard geometry and label treatment. Task dimensions grow with text; events and gateways reserve external label bounds. All shape positions use a fixed 10-unit grid. Shape sizes and track heights are calculated rather than exposed as user settings.

Within each process/subprocess, Dagre ranks the control graph and handles cycles. A lane packer fixes responsibilities into horizontal bands and assigns non-overlapping tracks where branches share a rank. Data/artifact geometry follows the associated activity's lane without adding an illegal semantic lane reference. Expanded subprocesses are sized recursively before their parent is packed. Boundary events are attached to their host and receive reserved label and handler space.

The router searches a 10-unit grid with body and external-label obstacles. It prefers short routes, penalizes bends and already occupied routing cells, and emits orthogonal waypoints. Shared endpoints and graph crossings remain possible. Connection labels are placed alongside eligible route segments outside reserved object bounds. A failed allocation automatically retries with wider ranks and taller tracks up to four attempts. Bounded failures reject the edit, never commit a fallback drawing over the previous document.

Large documents, unsupported shapes, and excessive boundary-event counts are explicitly bounded; see README. This is not an unconstrained graph beautifier or a complete formal BPMN verifier.

## State, history and persistence

`useWorkspace.js` owns the worker request queue, active document, library and history. Successful semantic changes add the preceding XML to a 50-entry undo history and clear redo. Imports/open/new reset history after successful parsing/layout. Failed requests keep the prior active document and library. LocalStorage failures keep the in-memory document available for export and display a visible message.

The versioned storage key is `bpmn-studio:v1`. Each library item stores its id, title, canonical XML and update time. Documents never leave the browser except through user-requested downloads. There is no authentication or backend.

## Modules

| Module                           | Responsibility                                                                |
| -------------------------------- | ----------------------------------------------------------------------------- |
| `App.jsx`                        | Compose editor chrome and dialogs; connect user actions to the workspace.     |
| `components/DiagramCanvas.jsx`   | Native BPMN rendering, selection, insertion overlay, zoom/pan and SVG export. |
| `components/Inspector.jsx`       | Element properties and legal target selection.                                |
| `components/Palette.jsx`         | Semantic element creation, never coordinate placement.                        |
| `components/ValidationPanel.jsx` | Error/warning distinction and navigation to affected elements.                |
| `domain/model.js`                | XML model helpers and reference management.                                   |
| `domain/rules.js`                | Shared profiles, dimensions and connection guards.                            |
| `domain/mutations.js`            | Atomic semantic actions.                                                      |
| `domain/layout.js`, `router.js`  | Process-aware packing, routing and BPMN DI.                                   |
| `domain/validation.js`           | Document validation plus compiled bpmnlint rules.                             |
| `scripts/generate-lint.mjs`      | Generate a browser-safe bundled linter from pinned dependencies.              |

## Extending the profile

Add the element's profile, contextual creation/connection rules, mutation/reference handling, inspector controls, geometry rules and validation together. Add a BPMN round-trip test and an adversarial layout fixture before exposing it in the palette. Do not introduce coordinate-editing controls as a workaround for unsupported layouts.

## Connector alignment and return paths

Shape centers are aligned on the 10-unit grid independently of their dimensions. Clear horizontal and vertical connections stay straight. Routing selects entry/exit sides from the actual direction of travel and preserves the arrow approach direction.

Simple return chains are inverted only in the temporary ranking graph, positioning their steps between a split and the earlier step they return to. Their BPMN source/target references, lane assignments, conditions and execution order are untouched. Return steps can therefore receive arrows on their right and send them from their left. Branches with ambiguous joins retain general graph ranking and obstacle routing. Regression tests cover mixed-size alignment, straight vertical routes, backward ports and reference preservation.

### Centered connections and compact return paths

Connections attach at side midpoints. Aligned forward steps use a single straight segment when unobstructed. Simple gateway → revision task → earlier task loops can share a layout rank across different lanes: the revision task is placed above/below its target, the branch enters the revision task from the appropriate horizontal side, and the return uses centered bottom/top ports when clear. Same-lane chains keep separate ranks, and lane packing and obstacle checks remain active. No BPMN sequence-flow direction is reversed by this geometry policy.

BPMN 2.0 section 7.5 permits incoming and outgoing flows on any side of a flow object; centered ports and compact returns are readability policies, not extra BPMN semantic restrictions. See the [OMG specification](https://www.omg.org/spec/BPMN/2.0/PDF/).

### Joint endpoint allocation for longer loops

Routing now allocates incoming and outgoing face roles from all incident edges before drawing a scope. Forward-flow preferences carry more weight than return preferences, and an object's incoming and outgoing arrows cannot claim the same midpoint. Short endpoint corridors are reserved ahead of time so an unrelated earlier-routed wire cannot occupy a later arrow's approach. A* prohibits travel over an existing segment in the opposing direction and tries alternative centered faces when an approach is obstructed. Cross-pool message routing honors already routed sequence-flow faces and segments.

One-task returns may align vertically with earlier work. Longer runs are grouped as described below; all tasks retain their responsibility assignments and remain packed without overlap. Same-lane chains remain distinct objects. Graph traversal begins at start/source nodes so imported XML element order does not determine which route is recognized as returning. Semantic source/target references remain unchanged.

Regression coverage includes the reported two-forward-task/one-extra-return-task edit sequence, longer chains across all three lanes, reversed XML order, independent return branches, endpoint centers, orthogonality, body clearance, opposing-segment overlap, and editing/reloading through the browser. These checks cover those patterns; they do not assert an aesthetic optimum for every arbitrary graph.

The blue insertion handle follows the selected step’s actual outgoing sequence-flow waypoint instead of always occupying its right-hand face. The browser regression checks its left-center position on a grouped backward run.

### Grouped backward runs

For multi-task return chains, keep consecutive tasks together in their lane instead of aligning the final task to an earlier task in a different lane. Ranking favors short internal return edges, and a local packing pass closes extra column gaps with the normal 70-unit task spacing when the same row has clear body/label space. Responsibility assignments and collision checks are preserved. One-task loops can still align vertically with their target.

The final task of a grouped backward run leaves from its left midpoint and can enter the earlier work from its top midpoint; this keeps the existing forward-facing outlet separate. The insertion handle follows that left outlet. Tests assert adjacency, centered endpoints, clean return routing, and unchanged overlap safeguards across the chain/lane matrix and browser edit/reload flow.
