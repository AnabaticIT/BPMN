# Design notes

BPMN Studio is a desktop-first editing tool with a plain, white interface. The layout is a document header, a compact tool strip, a palette on the left, a dotted canvas in the middle, a properties panel on the right, and validation and status strips at the bottom. There is no marketing page, photography or decorative artwork; all interface and BPMN graphics are code or SVG.

![Editor at 1440 × 900](screenshot.png)

## Visual tokens

| Token           | Value                                                  |
| --------------- | ------------------------------------------------------ |
| Panels          | `#ffffff`                                              |
| Canvas          | `#f7f9fc` with a dotted grid                           |
| Text            | `#142036`                                              |
| Secondary text  | `#65728a`                                              |
| Borders         | `#dce2eb`                                              |
| Actions         | `#0755ff`                                              |
| Control corners | 4 to 6 px                                              |
| Typeface        | Inter, bundled locally; 12 to 13 px for controls       |
| Diagram text    | 16 px inside shapes, 14 px for external labels at 100% |

Icons in the interface come from Lucide. BPMN shapes are rendered by bpmn-js with its standard symbols, so exported SVG and PNG files match what other BPMN tools show.

## Components

Primary, outlined and danger buttons; icon buttons; palette rows grouped into Flow, Activities, Structure, and Data and artifacts; property fields and notes; connection rows; validation rows; zoom controls; and dialogs. Palette rows that need a selection (boundary event, group) are disabled until a suitable element is selected.

## Narrow screens

Below 850 px the palette shrinks to icons and the properties panel becomes an overlay that starts closed and opens when an element is selected. The page never scrolls sideways at 390 px, and the diagram stays pannable and zoomable. The browser suite checks these rules.

## Interaction rules

- Dragging the canvas pans it; it never moves an element.
- Selecting an element shows its properties and a blue insertion handle for adding the next step.
- Every edit is applied to the BPMN document, laid out again and then rendered, so the picture always matches the saved XML.
- The bpmn.io logo stays visible, as the bpmn-js license requires.
