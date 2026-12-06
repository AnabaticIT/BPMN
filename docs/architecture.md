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

Within each process/subprocess, `placement.js` finds back edges with a depth-first search (default branches first), ranks the remaining graph by longest path, and assigns each node a track inside its lane. Branches are ordered by their position in the search tree, so nested splits keep their branches together and exception paths from boundary events sit below their host. Column positions come from a longest-path constraint solve over real body, label and boundary widths, so a long path in one lane does not stretch a short path in another. Artifacts sit above the element they are associated with, or below it when a return path enters that element from above. Data/artifact geometry follows the associated activity's lane without adding an illegal semantic lane reference. Expanded subprocesses are sized recursively before their parent is packed. Boundary events are attached to their host and receive reserved label and handler space.

The router searches a 10-unit grid with body and external-label obstacles. It prefers short routes, penalizes bends and already occupied routing cells, and emits orthogonal waypoints. Shared endpoints and graph crossings remain possible. Connection labels are placed alongside eligible route segments outside reserved object bounds. A failed allocation retries with wider ranks and taller tracks within that scope, up to four attempts. Completed child scopes are cached, so a difficult sibling does not inflate the entire diagram. Bounded failures reject the edit, never commit a fallback drawing over the previous document.

Large documents, unsupported shapes, and excessive boundary-event counts are explicitly bounded; see README. This is not an unconstrained graph beautifier or a complete formal BPMN verifier.

## State, history and persistence

`useWorkspace.js` owns the worker request queue, active document, library and history. Successful semantic changes add the preceding XML to a 50-entry undo history and clear redo. Imports/open/new reset history after successful parsing/layout. Failed requests keep the prior active document and library. LocalStorage failures keep the in-memory document available for export and display a visible message.

The versioned storage key is `bpmn-studio:v1`. Each library item stores its id, title, canonical XML and update time. Documents never leave the browser except through user-requested downloads. There is no authentication or backend.

## Modules

| Module                                                                     | Responsibility                                                                |
| -------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `App.jsx`                                                                  | Compose editor chrome and dialogs; connect user actions to the workspace.     |
| `components/DiagramCanvas.jsx`                                             | Native BPMN rendering, selection, insertion overlay, zoom/pan and SVG export. |
| `components/Inspector.jsx`                                                 | Element properties and legal target selection.                                |
| `components/Palette.jsx`                                                   | Semantic element creation, never coordinate placement.                        |
| `components/ValidationPanel.jsx`                                           | Error/warning distinction and navigation to affected elements.                |
| `domain/model.js`                                                          | XML model helpers and reference management.                                   |
| `domain/rules.js`                                                          | Shared profiles, dimensions and connection guards.                            |
| `domain/mutations.js`                                                      | Atomic semantic actions.                                                      |
| `domain/layout.js`, `placement.js`, `ranking.js`, `spine.js`, `router.js`  | Lane-aware placement, routing, labels, group frames and BPMN DI.              |
| `domain/validation.js`                                                     | Document validation plus compiled bpmnlint rules.                             |
| `scripts/generate-lint.mjs`                                                | Generate a browser-safe bundled linter from pinned dependencies.              |

## Extending the profile

Add the element's profile, contextual creation/connection rules, mutation/reference handling, inspector controls, geometry rules and validation together. Add a BPMN round-trip test and an adversarial layout fixture before exposing it in the palette. Do not introduce coordinate-editing controls as a workaround for unsupported layouts.

## Connector alignment and compaction

`spine.js` chooses a continuous forward route in the acyclic rank projection, and `placement.js` keeps that route on the first track of each lane. The constraint solver places each node as far left as its predecessors and same-track neighbors allow, using actual body, external-label and boundary-event extents. Same-track neighbors and forward cross-track dependencies impose minimum spacing. This removes empty columns that a longer path in another lane previously imposed on a short serial path. Ordinary task pairs keep the normal 70-unit gap; labels and attached events retain their required clearance.

The selected forward route is packed first. Unbranching same-lane runs are allocated as units, including their final task, gateway or end event. Tracks protect a preferred corridor only when both endpoints actually occupy that track; a bypass in another row cannot push the main route out of alignment. Return entries/exits between different tracks do not reserve an imaginary horizontal corridor.

Simple return chains are removed from ranking and placed afterwards, right to left, ending under or over the step they revisit. Their BPMN direction, conditions, default branches, references and lane assignments stay intact. Consecutive return steps stay grouped. The last return step can share a center column with the earlier step it revisits, including when multiple tasks or gateways precede it. The solver accepts that alignment only when the ordering constraints remain feasible. Clear aligned returns use centered bottom/top ports; other returns use centered orthogonal bends. An incoming branch approaches a return run from the right even when compaction puts its split slightly to the left of the run.

Each expanded subprocess reserves a title strip above its child lanes and routes. Track heights derive from the tallest body, aligned smaller bodies, external labels, boundary-event labels and routing gutters. The layout trims unused vertical padding while retaining room for arrow approaches and labels. No coordinate-placement controls are exposed.

## Routing and endpoint reservations

Shape centers and routing waypoints use a 10-unit grid. Connections attach at side midpoints, and unobstructed aligned steps use a single straight segment. Routing allocates incoming and outgoing face roles jointly before drawing a scope. Clear horizontal primary paths and unbranching runs take priority in face allocation. Other direction preferences are balanced next, then usable face count breaks exact ties. Incoming/outgoing arrows cannot claim the same midpoint.

Short endpoint corridors are reserved before routing. A connection may use only its selected source and target corridors, so an incoming route cannot occupy a different face needed by that object's later outgoing route. A* avoids bodies and external labels, prohibits opposing segment overlap and tries alternative centered faces when an approach is obstructed. Long connections first try visibility gutters around large expanded subprocesses; every candidate checks the same grid, obstacles, approach directions and reservations before it is accepted. Cross-pool messages respect existing sequence-flow faces and routes. Failed routing retries with additional space; it never installs an unsafe fallback.

BPMN 2.0 section 7.5 permits incoming and outgoing flows on any side of a flow object. Centered ports, grouping and compaction are editor readability policies. See the [OMG specification](https://www.omg.org/spec/BPMN/2.0/PDF/).

Lane dividers may be crossed vertically, but connectors cannot run along them and connection labels cannot straddle them. Connection labels are placed after all lines in the scope are routed. They avoid object bounds, other labels, every connector and the subprocess title strip. External object labels share the exact horizontal center of their host.

The insertion handle follows the selected step's actual outgoing waypoint, including left, top and bottom outlets, and scales with the diagram.

Regression coverage includes the reported return-gateway layout and a 225-case combination matrix of forward lengths, return lengths, intervening gateways and all three example lanes, with reversed XML ordering. Additional cases cover mixed dimensions, independent return branches, messages, semantic preservation and repeatable XML reimport. Checks enforce body clearance, midpoint ports, orthogonality, distinct incoming/outgoing faces, opposing-segment avoidance and compact straight forward chains. Browser checks exercise import, editing, persistence, zoom and desktop/mobile rendering. These checks cover those graph families; they do not establish a globally optimal layout for every arbitrary BPMN graph.

## Complete expanded-process regression

The nested-layout regression uses a generic counterpart of the reported 136-step, 159-flow graph with eight expanded subprocesses, including a nested subprocess, and seventeen lane bands. It stores only generic names and graph topology. Checks cover containment below subprocess headers, sibling separation, centered ports and labels, orthogonal routes, aligned straight serial runs, connector-label clearance, opposing-segment avoidance, semantic preservation through XML reimport and independent spacing of sibling scopes. Browser coverage imports, edits, exports and reloads the whole graph on desktop and mobile.
