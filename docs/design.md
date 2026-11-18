# Design specification and verification

## Reference and system

The full-screen generated concept established a white, restrained, desktop-first BPMN tool: a top document header, compact tool strip, left semantic palette, dotted central canvas, right properties inspector, and bottom validation/status strips. It is a functional editor rather than a marketing page.

The concept's native resolution is **1568 × 1003**. Implementation screenshots were captured at that exact resolution, at the initial diagram/selection state, with a separate **390 × 844** narrow-screen check. The browser plugin was unavailable and the cloud-browser connection failed, so Playwright with system Chromium was used. `view_image` was used to inspect both the concept and the latest production screenshot together.

Workspace evidence (session-local files, not runtime app assets):

- Concept: `/workspace/generated_images/exec-053b0058-d814-4c8d-80bf-cda2d0880733.png`
- Production desktop: `/workspace/scratch/bpmn-final-desktop.png`
- Narrow screen: `/workspace/scratch/bpmn-final-mobile.png`

Design tokens: white panels (`#ffffff`), cool canvas (`#f7f9fc`), dark slate text (`#142036`), muted slate (`#65728a`), borders (`#dce2eb`), blue actions (`#0755ff`), 4–6 px control corners, restrained elevation. Inter is bundled locally. The chrome uses deliberate 12–13 px control typography; canvas text is 16 px inside shapes and 14 px for external labels before viewport scaling. The reference has no photography, raster product art, hero section, or decorative assets; all UI and BPMN geometry are native code/SVG.

Component families: primary/outlined/danger buttons, icon buttons, semantic palette rows, properties fields, connection rows, validation rows, zoom controls, and focused dialogs. The app uses open rails and a single canvas. Inspector overflow is scrollable, and narrow screens use an overlay inspector and compact palette.

## Fidelity ledger

| Comparison                 | Concept evidence                                                               | Render evidence and resolution                                                                                                                                                          |
| -------------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Screen architecture        | Header, tool strip, palette/canvas/inspector, validation and footer.           | Same complete app structure; sidebars are 224/280 px to keep the larger functional palette and canvas usable.                                                                           |
| Palette and selected state | Blue actions, white surfaces, cool dotted canvas and blue selected task.       | Colors and restrained borders retained. Native selection outline and insertion overlay are blue; no decorative wrappers or gradients were added.                                        |
| Typography                 | Inter-like compact sans, strong panel headings, smaller secondary text.        | Bundled Inter; chrome and diagram text audited separately. Small initial canvas labels were enlarged and rank gaps reduced for readability.                                             |
| Diagram layout             | Three lanes, approval decision, revision branch and purchase-order completion. | Same seven-step example, with the actual return connection to review rendered. Automatic packing centers different node shapes and reserves routing/label space.                        |
| Icons and BPMN shapes      | Thin outline controls and geometric BPMN elements.                             | Lucide chrome; native bpmn-js BPMN symbols. Gateways use their standard markers and external labels.                                                                                    |
| Spacing and containers     | Airy canvas, compact side rails, no card grid.                                 | Preserved. Label-aware sizing, boundary-event reserves and route retries prevent manual spacing work.                                                                                   |
| Responsiveness             | Desktop editor is the primary surface.                                         | No page overflow at 390 px. Palette compacts to accessible icons; inspector can close; diagram remains pannable/zoomable. Small-screen overview is deliberately fitted to the viewport. |
| Core interactions          | Selection, insertion, properties, validation, import/export, zoom.             | Real XML-backed edits, automatic layout, history, local library and real downloads were exercised.                                                                                      |

## Copy audit and necessary functional differences

The primary copy is retained: BPMN Studio, Purchase approval, Workspace, Import, Export, Elements, Properties, Name, Type, Lane, Documentation, Connections, Add next step, Validation, No structural errors, My diagrams, New diagram, Automatic layout, and Layout managed automatically.

Recorded functional differences from the generated mockup:

- Catch, throw and boundary-event palette rows expose the agreed event coverage. Palette density is adjusted to fit them.
- The selected element identifies itself as **User Task**, matching its semantic type.
- The real loop adds **Revise request** to the review task's incoming list.
- **Add branch** appears for eligible gateways, rather than being offered on the selected task as in the concept.
- A target selector implements valid existing-step and cross-pool connections. It adds functional inspector content below the concept's simpler fields.
- The unused settings icon becomes **Toggle properties**. Automatic layout has no free-positioning settings.
- The native renderer retains vertical lane headings, standard task/event/gateway markers, external gateway labels, and required bpmn.io attribution. The hand-drawn concept's BPMN geometry is not substituted for the standards-aware renderer.
- Zoom is calculated from the actual managed diagram, rather than hard-coded to the concept's illustrative 85%.

These differences are intentional consequences of the agreed functionality and native BPMN rendering. They are not placeholder controls. The implementation was visually verified against the active reference with those differences recorded; it is not claimed to be a pixel-identical rendering of the generated image.

## Verification evidence

- 14 domain scenarios passed, covering XML/reference integrity, branching, lanes, typed events, boundary handlers, expanded subprocesses, grid coordinates, obstacle routing and failed imports.
- Five browser scenarios passed, covering insertion/properties, lane changes, drag locking, history, persistence/library, branches, import normalization, XML/SVG/PNG downloads, validation navigation/export gating and narrow-screen overflow.
- Production build passed. A production-bundle smoke check completed an edit with the browser offline, recorded no page errors, and made no external network requests.
- An edited XML export was separately accepted by the official OMG XSD schemas using lxml.

Visual review covered copy, panel architecture, typography, palette, icon/shape treatment, spacing, default viewport behavior, and responsive controls. The remaining differences are the functional/native-renderer choices listed above.
