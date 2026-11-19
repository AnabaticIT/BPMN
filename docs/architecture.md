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

| Module                                           | Responsibility                                                                |
| ------------------------------------------------ | ----------------------------------------------------------------------------- |
| `App.jsx`                                        | Compose editor chrome and dialogs; connect user actions to the workspace.     |
| `components/DiagramCanvas.jsx`                   | Native BPMN rendering, selection, insertion overlay, zoom/pan and SVG export. |
| `components/Inspector.jsx`                       | Element properties and legal target selection.                                |
| `components/Palette.jsx`                         | Semantic element creation, never coordinate placement.                        |
| `components/ValidationPanel.jsx`                 | Error/warning distinction and navigation to affected elements.                |
| `domain/model.js`                                | XML model helpers and reference management.                                   |
| `domain/rules.js`                                | Shared profiles, dimensions and connection guards.                            |
| `domain/mutations.js`                            | Atomic semantic actions.                                                      |
| `domain/layout.js`, `compaction.js`, `router.js` | Process-aware packing, routing and BPMN DI.                                   |
| `domain/validation.js`                           | Document validation plus compiled bpmnlint rules.                             |
| `scripts/generate-lint.mjs`                      | Generate a browser-safe bundled linter from pinned dependencies.              |

## Extending the profile

Add the element's profile, contextual creation/connection rules, mutation/reference handling, inspector controls, geometry rules and validation together. Add a BPMN round-trip test and an adversarial layout fixture before exposing it in the palette. Do not introduce coordinate-editing controls as a workaround for unsupported layouts.

## Connector alignment and compaction

Dagre determines graph order and initial non-overlapping tracks. A separate constraint solver then packs each track from left to right using actual body, external-label and boundary-event extents. Same-track neighbors and forward cross-track dependencies impose minimum spacing. This removes empty columns that a longer path in another lane previously imposed on a short serial path. Ordinary task pairs keep the normal 70-unit gap; labels and attached events retain their required clearance.

Forward work is packed before return-only work. Tracks protect the corridors of their internal sequence flows so an unrelated return task cannot be placed between two forward tasks and force a detour. Return entries/exits between different tracks are not treated as same-track corridors.

Simple return chains are inverted only in the temporary ranking graph. Their BPMN direction, conditions, default branches, references and lane assignments stay intact. Consecutive return steps stay grouped. The last return step can share a center column with the earlier step it revisits, including when multiple tasks or gateways precede it. The solver accepts that alignment only when the ordering constraints remain feasible. Clear aligned returns use centered bottom/top ports; other returns use centered orthogonal bends. An incoming branch approaches a return run from the right even when compaction puts its split slightly to the left of the run.

Track heights derive from the tallest body, aligned smaller bodies, external labels, boundary-event labels and routing gutters. The layout trims unused vertical padding while retaining room for arrow approaches and labels. No coordinate-placement controls are exposed.

## Routing and endpoint reservations

Shape centers and routing waypoints use a 10-unit grid. Connections attach at side midpoints, and unobstructed aligned steps use a single straight segment. Routing allocates incoming and outgoing face roles jointly before drawing a scope. Forward preferences carry more weight than return preferences, and incoming/outgoing arrows cannot claim the same midpoint.

Short endpoint corridors are reserved before routing. A connection may use only its selected source and target corridors, so an incoming route cannot occupy a different face needed by that object's later outgoing route. A* avoids bodies and external labels, prohibits opposing segment overlap and tries alternative centered faces when an approach is obstructed. Cross-pool messages respect existing sequence-flow faces and routes. Failed routing retries with additional space; it never installs an unsafe fallback.

BPMN 2.0 section 7.5 permits incoming and outgoing flows on any side of a flow object. Centered ports, grouping and compaction are editor readability policies. See the [OMG specification](https://www.omg.org/spec/BPMN/2.0/PDF/).

The insertion handle follows the selected step's actual outgoing waypoint, including left, top and bottom outlets, and scales with the diagram.

Regression coverage includes the reported return-gateway layout and a 225-case combination matrix of forward lengths, return lengths, intervening gateways and all three example lanes, with reversed XML ordering. Additional cases cover mixed dimensions, independent return branches, messages, semantic preservation and repeatable XML reimport. Checks enforce body clearance, midpoint ports, orthogonality, distinct incoming/outgoing faces, opposing-segment avoidance and compact straight forward chains. Browser checks exercise import, editing, persistence, zoom and desktop/mobile rendering. These checks cover those graph families; they do not establish a globally optimal layout for every arbitrary BPMN graph.
