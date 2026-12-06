import {
  ArrowRight,
  GitBranch,
  Plus,
  Trash2,
  X,
  RectangleHorizontal,
  Circle,
  Diamond,
  Info,
  Link2,
} from "lucide-react";
import { useState } from "react";

function Field({
  label,
  value,
  onChange,
  multiline = false,
  placeholder,
  maxLength = 160,
}) {
  const props = {
    defaultValue: value,
    onBlur: (e) => {
      if (e.target.value !== value) onChange(e.target.value);
    },
    maxLength,
    placeholder,
  };
  return (
    <label className="field">
      <span>{label}</span>
      {multiline ? <textarea {...props} rows={3} /> : <input {...props} />}
    </label>
  );
}
function SelectField({ label, value, options, onChange }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map(([value, label]) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
const tasks = [
  "Task",
  "UserTask",
  "ServiceTask",
  "ManualTask",
  "SendTask",
  "ReceiveTask",
  "BusinessRuleTask",
  "ScriptTask",
  "CallActivity",
];
const subprocesses = ["SubProcess", "Transaction", "AdHocSubProcess"];
const markers = [
  ["", "None"],
  ["Loop", "Loop"],
  ["Parallel", "Parallel multi-instance"],
  ["Sequential", "Sequential multi-instance"],
];
const gateways = [
  "ExclusiveGateway",
  "ParallelGateway",
  "InclusiveGateway",
  "EventBasedGateway",
  "ComplexGateway",
];
const titleCase = (text) =>
  text.replace(/([a-z])([A-Z])/g, "$1 $2").replace("Sub Process", "Subprocess");
export function Inspector({ selected, busy, onEdit, onClose, onFocus }) {
  const [target, setTarget] = useState(""),
    [connection, setConnection] = useState("sequence");
  const update = (field, value) =>
    onEdit({ type: "update", id: selected.id, field, value });
  const Icon = selected?.isGateway
    ? Diamond
    : selected?.isEvent
      ? Circle
      : RectangleHorizontal;
  let eventTypes = selected?.eventOptions || [];
  if (selected?.event && !eventTypes.includes(selected.event))
    eventTypes = [...eventTypes, selected.event];
  const targets =
    connection === "message"
      ? selected?.messageTargets || []
      : selected?.connectTargets || [];
  return (
    <aside className="inspector">
      <div className="panel-heading inspector-heading">
        <h2>Properties</h2>
        <button
          className="icon-button"
          onClick={onClose}
          aria-label="Close properties"
        >
          <X size={18} />
        </button>
      </div>
      {!selected ? (
        <div className="selection-empty">
          <Info size={25} />
          <h3>Select an element</h3>
          <p>Click a step, connection, pool, or lane to edit its properties.</p>
          <p>The layout takes care of itself.</p>
        </div>
      ) : (
        <div className="inspector-scroll" key={selected.id}>
          <div className="element-type">
            <Icon size={21} />
            <strong>{titleCase(selected.kind)}</strong>
          </div>
          <fieldset disabled={busy}>
            {selected.isDataAssociation ? null : (
              <Field
                key={`${selected.id}-name-${selected.name}`}
                label={selected.kind === "TextAnnotation" ? "Text" : "Name"}
                value={selected.name}
                onChange={(v) => update("name", v)}
              />
            )}
            {selected.isTask ? (
              <SelectField
                label="Type"
                value={selected.kind}
                options={tasks.map((t) => [t, titleCase(t)])}
                onChange={(v) => update("kind", v)}
              />
            ) : null}
            {selected.isSubProcess && !selected.eventSubprocess ? (
              <SelectField
                label="Type"
                value={selected.kind}
                options={subprocesses.map((t) => [
                  t,
                  t === "AdHocSubProcess" ? "Ad-hoc subprocess" : titleCase(t),
                ])}
                onChange={(v) => update("kind", v)}
              />
            ) : null}
            {selected.isGateway ? (
              <SelectField
                label="Type"
                value={selected.kind}
                options={gateways.map((t) => [t, titleCase(t)])}
                onChange={(v) => update("kind", v)}
              />
            ) : null}
            {selected.isEvent ? (
              <SelectField
                label="Event definition"
                value={selected.event}
                options={eventTypes.map((t) => [t, t || "None"])}
                onChange={(v) => update("event", v)}
              />
            ) : null}
            {selected.canInterrupt ? (
              <label className="checkbox-field">
                <input
                  type="checkbox"
                  checked={selected.interrupting}
                  onChange={(e) => update("interrupting", e.target.checked)}
                />{" "}
                Interrupting
              </label>
            ) : null}
            {selected.link ? (
              <p className="field-note">
                Link events with the same name form a pair. Renaming one renames
                its partner.
              </p>
            ) : null}
            {selected.forCompensation ? (
              <p className="field-note">
                Compensation handler, started by its compensation boundary
                event.
              </p>
            ) : null}
            {selected.isActivity && !selected.eventSubprocess ? (
              <SelectField
                label="Marker"
                value={selected.marker}
                options={markers}
                onChange={(v) => update("marker", v)}
              />
            ) : null}
            {selected.isDataAssociation ? (
              <SelectField
                label="Direction"
                value={selected.direction}
                options={[
                  ["output", "Step writes this data"],
                  ["input", "Step reads this data"],
                ]}
                onChange={(v) => update("direction", v)}
              />
            ) : null}
            {selected.event === "Timer" ? (
              <Field
                label="Duration (ISO 8601)"
                value={selected.timer}
                placeholder="PT1H"
                onChange={(v) => update("timer", v)}
              />
            ) : null}
            {selected.isFlowNode && selected.lanes.length ? (
              <SelectField
                label="Lane"
                value={selected.lane}
                options={selected.lanes.map((l) => [l.id, l.name])}
                onChange={(v) => update("lane", v)}
              />
            ) : null}
            {selected.groups?.length && selected.kind !== "BoundaryEvent" ? (
              <SelectField
                label="Group"
                value={selected.group}
                options={[
                  ["", "None"],
                  ...selected.groups.map((g) => [g.id, g.name]),
                ]}
                onChange={(v) => update("group", v)}
              />
            ) : null}
            <Field
              label="Documentation"
              value={selected.documentation}
              onChange={(v) => update("documentation", v)}
              multiline
              maxLength={4000}
              placeholder="Describe this element…"
            />
            {selected.canCondition ? (
              <Field
                label="Condition"
                value={selected.condition}
                onChange={(v) => update("condition", v)}
                placeholder="e.g. amount > 1000"
              />
            ) : null}
            {selected.canDefault ? (
              <label className="checkbox-field">
                <input
                  type="checkbox"
                  checked={selected.default}
                  onChange={(e) => update("default", e.target.checked)}
                />{" "}
                Default branch
              </label>
            ) : null}
          </fieldset>
          {selected.isFlowNode ? (
            <section className="connections-section">
              <h3>Connections</h3>
              {[
                ["Incoming", selected.incoming],
                ["Outgoing", selected.outgoing],
              ].map(([label, flows]) => (
                <div className="connection-row" key={label}>
                  <span>{label}</span>
                  <div>
                    {flows.length ? (
                      flows.map((f) => (
                        <button
                          className="connection-link"
                          key={f.id}
                          onClick={() => onFocus(f.id)}
                        >
                          {f.name}
                          <ArrowRight size={12} />
                        </button>
                      ))
                    ) : (
                      <span className="muted">None</span>
                    )}
                  </div>
                </div>
              ))}
              {selected.kind !== "EndEvent" ? (
                <button
                  className="button outline-blue"
                  disabled={busy}
                  onClick={() =>
                    onEdit({ type: "add", kind: "Task", id: selected.id })
                  }
                >
                  <Plus size={16} /> Add next step
                </button>
              ) : null}
              {selected.isGateway && selected.kind !== "EventBasedGateway" ? (
                <button
                  className="button"
                  disabled={busy}
                  onClick={() => onEdit({ type: "branch", id: selected.id })}
                >
                  <GitBranch size={16} /> Add branch
                </button>
              ) : null}
            </section>
          ) : null}
          {selected.kind === "SubProcess" ? (
            <p className="inspector-note">
              Select this subprocess and add an element to insert it inside.
              Click its child steps to edit them.
            </p>
          ) : null}
          {selected.isFlowNode || selected.kind === "Participant" ? (
            <section className="connect-section">
              <h3>Connect to an element</h3>
              <SelectField
                label="Connection type"
                value={connection}
                options={[
                  ["sequence", "Sequence flow"],
                  ["message", "Message flow"],
                ]}
                onChange={(v) => {
                  setConnection(v);
                  setTarget("");
                }}
              />
              <label className="field">
                <span>Target</span>
                <select
                  aria-label="Connection target"
                  value={target}
                  onChange={(e) => setTarget(e.target.value)}
                >
                  <option value="">
                    {targets.length
                      ? "Choose a valid target…"
                      : "No valid targets"}
                  </option>
                  {targets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </label>
              <button
                className="button"
                disabled={busy || !target}
                onClick={() => {
                  onEdit({
                    type: "connect",
                    id: selected.id,
                    target,
                    connection,
                  });
                  setTarget("");
                }}
              >
                <Link2 size={16} /> Connect
              </button>
            </section>
          ) : null}
          <button
            className="button danger"
            disabled={busy}
            onClick={() => onEdit({ type: "delete", id: selected.id })}
          >
            <Trash2 size={16} /> Delete element
          </button>
          <span className="element-id">{selected.id}</span>
        </div>
      )}
    </aside>
  );
}
