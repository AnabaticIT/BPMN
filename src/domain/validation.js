import { Linter, config, resolver } from "../generated/lint";
import { allLanes, collaboration, is, kind, processes, walk } from "./model";
import { hasDefinition, messageError, profile } from "./rules";
export async function validate(definitions, geometry) {
  // Rule factories may retain per-run state. Never reuse their cached instances.
  const linter = new Linter({ config, resolver });
  const issues = [];
  const add = (element, message, severity = "error", rule = "structure") =>
    issues.push({ id: element.id, message, severity, rule });
  const elements = walk(definitions);
  for (const e of elements) {
    if (is(e, "SequenceFlow")) {
      const s = e.sourceRef,
        t = e.targetRef;
      if (!s || !t) add(e, "A sequence flow needs a source and target.");
      else {
        if (s.$parent !== t.$parent || e.$parent !== s.$parent)
          add(e, "Sequence flows cannot cross pool or subprocess boundaries.");
        if (!profile(s)?.outgoing)
          add(e, "This event cannot have outgoing sequence flows.");
        if (!profile(t)?.incoming)
          add(
            e,
            "Start and boundary events cannot have incoming sequence flows.",
          );
        if (s.triggeredByEvent || t.triggeredByEvent)
          add(e, "Event subprocesses cannot connect to sequence flows.");
        if (
          (is(s, "ParallelGateway") || is(s, "EventBasedGateway")) &&
          e.conditionExpression
        )
          add(e, "This gateway does not allow conditions on outgoing flows.");
        if (
          (is(s, "ExclusiveGateway") || is(s, "InclusiveGateway")) &&
          s.outgoing?.length > 1 &&
          s.default !== e &&
          !e.conditionExpression?.body?.trim()
        )
          add(e, "Define a condition or mark this branch as the default.");
        if (s.default === e && e.conditionExpression)
          add(e, "A default flow must not have a condition.");
      }
    }
    if (is(e, "MessageFlow")) {
      const error = messageError(e.sourceRef, e.targetRef);
      if (error) add(e, error);
    }
    if (is(e, "BoundaryEvent")) {
      if (
        !is(e.attachedToRef, "Activity") ||
        e.attachedToRef?.$parent !== e.$parent
      )
        add(e, "Attach boundary events to an activity in the same scope.");
      if (!e.eventDefinitions?.length)
        add(e, "Choose a boundary event definition.");
      if (
        e.eventDefinitions?.some((d) => is(d, "CancelEventDefinition")) &&
        !is(e.attachedToRef, "Transaction")
      )
        add(e, "A cancel event must be attached to a transaction.");
      if (
        e.eventDefinitions?.some((d) => is(d, "CompensateEventDefinition")) &&
        e.outgoing?.length
      )
        add(
          e,
          "Compensation boundary events cannot have outgoing sequence flows.",
        );
      if (
        e.cancelActivity === false &&
        e.eventDefinitions?.some(
          (d) =>
            is(d, "ErrorEventDefinition") || is(d, "CancelEventDefinition"),
        )
      )
        add(
          e,
          "Error and cancel boundary events must interrupt their activity.",
        );
    }
    if (is(e, "IntermediateCatchEvent") && !e.eventDefinitions?.length)
      add(e, "A catching event needs an event definition.");
    if (hasDefinition(e, "Link")) {
      const name = e.eventDefinitions.find((d) =>
        is(d, "LinkEventDefinition"),
      ).name;
      const peers = (e.$parent.flowElements || []).filter(
        (n) =>
          n !== e &&
          hasDefinition(n, "Link") &&
          n.eventDefinitions.find((d) => is(d, "LinkEventDefinition")).name ===
            name,
      );
      if (is(e, "IntermediateThrowEvent")) {
        if (!peers.some((n) => is(n, "IntermediateCatchEvent")))
          add(e, `Add a link catch event named "${name}" in this process.`);
        if (e.outgoing?.length)
          add(e, "A link throw event has no outgoing sequence flows.");
      } else {
        if (peers.some((n) => is(n, "IntermediateCatchEvent")))
          add(e, `Only one link catch event may be named "${name}".`);
        if (!peers.some((n) => is(n, "IntermediateThrowEvent")))
          add(
            e,
            `No link throw event leads to "${name}".`,
            "warn",
            "link-pair",
          );
        if (e.incoming?.length)
          add(e, "A link catch event has no incoming sequence flows.");
      }
    }
    if (e.isForCompensation) {
      if (e.incoming?.length || e.outgoing?.length)
        add(e, "A compensation handler has no sequence flows.");
      const linked = walk(definitions).some(
        (a) =>
          is(a, "Association") &&
          a.targetRef === e &&
          hasDefinition(a.sourceRef, "Compensate"),
      );
      if (!linked)
        add(
          e,
          "Connect this compensation handler from a compensation boundary event.",
          "warn",
          "compensation",
        );
    }
    if (is(e, "BoundaryEvent") && hasDefinition(e, "Compensate")) {
      const handler = (e.$parent.artifacts || []).some(
        (a) =>
          is(a, "Association") &&
          a.sourceRef === e &&
          a.targetRef?.isForCompensation,
      );
      if (!handler)
        add(e, "A compensation boundary event needs a compensation handler.");
    }
    if (is(e, "SubProcess") && e.triggeredByEvent) {
      const starts = (e.flowElements || []).filter((n) => is(n, "StartEvent"));
      if (starts.length !== 1)
        add(e, "An event subprocess has exactly one start event.");
      for (const start of starts)
        if (!start.eventDefinitions?.length)
          add(
            start,
            "An event subprocess starts with a trigger, not a blank start.",
          );
      if (e.incoming?.length || e.outgoing?.length)
        add(e, "Event subprocesses cannot connect to sequence flows.");
    }
    if (
      is(e, "StartEvent") &&
      e.isInterrupting === false &&
      (hasDefinition(e, "Error") || hasDefinition(e, "Compensate"))
    )
      add(e, "Error and compensation start events must interrupt.");
    if (
      is(e, "EndEvent") &&
      hasDefinition(e, "Cancel") &&
      !is(e.$parent, "Transaction")
    )
      add(e, "A cancel end event belongs inside a transaction.");
    if (is(e, "DataInputAssociation") && !e.targetRef)
      add(e, "A data input association needs a target.");
    if (is(e, "Group") && !e.categoryValueRef)
      add(e, "A group needs a category value.", "warn", "group");
    if (is(e, "Event"))
      for (const d of e.eventDefinitions || []) {
        if (
          is(d, "TimerEventDefinition") &&
          !d.timeDuration &&
          !d.timeDate &&
          !d.timeCycle
        )
          add(e, "Define a timer duration, date, or cycle.");
        if (is(e, "EndEvent") && is(d, "ErrorEventDefinition") && !d.errorRef)
          add(e, "An error end event must reference an error definition.");
        if (is(d, "SignalEventDefinition") && !d.signalRef)
          add(e, "A signal event must reference a signal definition.");
      }
    if (is(e, "Lane"))
      for (const node of e.flowNodeRef || [])
        if (!is(node, "FlowNode"))
          add(e, "Lanes may reference flow nodes only.");
    if (is(e, "FlowNode")) {
      const lanes = allLanes(e.$parent).filter(
        (l) => l.flowNodeRef?.includes(e) && !l.childLaneSet?.lanes?.length,
      );
      if (lanes.length > 1)
        add(e, "A flow node belongs to more than one leaf lane.");
    }
  }
  const lint = await linter.lint(definitions);
  for (const [rule, reports] of Object.entries(lint))
    for (const r of reports)
      issues.push({
        id: r.id,
        message: r.message,
        severity:
          r.category === "error" || r.category === "rule-error"
            ? "error"
            : "warn",
        rule,
      });
  if (!processes(definitions).length) add(definitions, "Add a process.");
  for (const p of processes(definitions))
    if (p.isExecutable)
      add(
        p,
        "Execution-engine extensions are preserved, but executable behavior is not validated by this modeling editor.",
        "warn",
        "execution-profile",
      );
  if (geometry) {
    const nodes = geometry.shapes.filter(
      (s) =>
        !is(s.element, "Participant") &&
        !is(s.element, "Lane") &&
        !is(s.element, "SubProcess") &&
        !is(s.element, "BoundaryEvent") &&
        !is(s.element, "Group"),
    );
    for (let i = 0; i < nodes.length; i++)
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i],
          b = nodes[j];
        if (
          a.x < b.x + b.width &&
          a.x + a.width > b.x &&
          a.y < b.y + b.height &&
          a.y + a.height > b.y
        )
          add(
            a.element,
            `Layout overlaps ${b.element.name || kind(b.element)}.`,
            "error",
            "layout",
          );
      }
  }
  return [
    ...new Map(issues.map((i) => [`${i.id}:${i.message}`, i])).values(),
  ].sort(
    (a, b) =>
      (a.severity === "error" ? 0 : 1) - (b.severity === "error" ? 0 : 1),
  );
}
