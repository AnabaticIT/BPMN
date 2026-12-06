import {
  Circle,
  CircleDot,
  CircleStop,
  Diamond,
  RectangleHorizontal,
  PanelLeft,
  Rows3,
  SquarePlus,
  File,
  Braces,
  Folder,
  Plus,
  Timer,
  CircleDashed,
  Type,
  Database,
  SquareDashed,
  Zap,
  SquareStack,
  ArrowRightToLine,
} from "lucide-react";
const EndEventIcon = (props) => (
  <Circle {...props} style={{ strokeWidth: 3 }} />
);
const groups = [
  [
    "FLOW",
    [
      ["StartEvent", "Start event", Circle],
      ["Task", "Task", RectangleHorizontal],
      ["ExclusiveGateway", "Gateway", Diamond],
      ["EndEvent", "End event", EndEventIcon],
      ["IntermediateCatchEvent", "Catch event", Timer],
      ["IntermediateThrowEvent", "Throw event", CircleDot],
      ["BoundaryEvent", "Boundary event", CircleDashed],
    ],
  ],
  [
    "ACTIVITIES",
    [
      ["SubProcess", "Subprocess", SquarePlus],
      ["EventSubProcess", "Event subprocess", Zap],
      ["Transaction", "Transaction", SquareStack],
      ["CallActivity", "Call activity", ArrowRightToLine],
    ],
  ],
  [
    "STRUCTURE",
    [
      ["Participant", "Pool", PanelLeft],
      ["Lane", "Swimlane", Rows3],
    ],
  ],
  [
    "DATA AND ARTIFACTS",
    [
      ["DataObjectReference", "Data object", File],
      ["DataStoreReference", "Data store", Database],
      ["TextAnnotation", "Annotation", Braces],
      ["Group", "Group", SquareDashed],
    ],
  ],
];
export function Palette({ selected, busy, onAdd, onLibrary, onNew }) {
  return (
    <aside className="palette">
      <div className="panel-heading">
        <h2>Elements</h2>
        <p>Select a step, then add an element.</p>
      </div>
      <div className="palette-scroll">
        {groups.map(([label, items]) => (
          <section className="element-group" key={label}>
            <h3>{label}</h3>
            {items.map(([kind, name, Icon]) => (
              <button
                key={kind}
                className="element-button"
                aria-label={name}
                disabled={
                  busy ||
                  (kind === "BoundaryEvent" && !selected?.isActivity) ||
                  (kind === "Group" &&
                    !(
                      selected?.isFlowNode && selected.kind !== "BoundaryEvent"
                    ))
                }
                onClick={() => onAdd(kind)}
                title={
                  kind === "BoundaryEvent"
                    ? "Attach a boundary event to a selected activity"
                    : kind === "Group"
                      ? "Start a group around the selected step"
                      : kind === "EventSubProcess"
                        ? "Add an event subprocess to the selected step's process"
                        : `Add ${name.toLowerCase()} at the selected insertion point`
                }
              >
                <Icon size={21} />
                <span>{name}</span>
                <Plus className="add-symbol" size={14} />
              </button>
            ))}
          </section>
        ))}
      </div>
      <div className="palette-bottom">
        <button className="text-button" onClick={onLibrary}>
          <Folder size={17} /> My diagrams
        </button>
        <button className="button outline-blue" onClick={onNew} disabled={busy}>
          <Plus size={17} /> New diagram
        </button>
      </div>
    </aside>
  );
}
