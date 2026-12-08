import { is, kind, processOf } from "./model";

// The same profiles drive creation, geometry, property controls and validation.
export const PROFILES = {
  StartEvent: {
    label: "Start event",
    shape: "event",
    incoming: false,
    outgoing: true,
    size: [40, 40],
  },
  EndEvent: {
    label: "End event",
    shape: "event",
    incoming: true,
    outgoing: false,
    size: [40, 40],
  },
  IntermediateCatchEvent: {
    label: "Catch event",
    shape: "event",
    incoming: true,
    outgoing: true,
    size: [40, 40],
  },
  IntermediateThrowEvent: {
    label: "Throw event",
    shape: "event",
    incoming: true,
    outgoing: true,
    size: [40, 40],
  },
  BoundaryEvent: {
    label: "Boundary event",
    shape: "event",
    incoming: false,
    outgoing: true,
    size: [40, 40],
    attached: true,
  },
  Task: {
    label: "Task",
    shape: "task",
    incoming: true,
    outgoing: true,
    size: [140, 80],
  },
  CallActivity: {
    label: "Call activity",
    shape: "task",
    incoming: true,
    outgoing: true,
    size: [140, 80],
  },
  Transaction: {
    label: "Transaction",
    shape: "subprocess",
    incoming: true,
    outgoing: true,
    size: [180, 100],
  },
  AdHocSubProcess: {
    label: "Ad-hoc subprocess",
    shape: "subprocess",
    incoming: true,
    outgoing: true,
    size: [180, 100],
  },
  SubProcess: {
    label: "Subprocess",
    shape: "subprocess",
    incoming: true,
    outgoing: true,
    size: [180, 100],
  },
  ExclusiveGateway: {
    label: "Exclusive gateway",
    shape: "gateway",
    incoming: true,
    outgoing: true,
    size: [60, 60],
  },
  ParallelGateway: {
    label: "Parallel gateway",
    shape: "gateway",
    incoming: true,
    outgoing: true,
    size: [60, 60],
  },
  InclusiveGateway: {
    label: "Inclusive gateway",
    shape: "gateway",
    incoming: true,
    outgoing: true,
    size: [60, 60],
  },
  EventBasedGateway: {
    label: "Event gateway",
    shape: "gateway",
    incoming: true,
    outgoing: true,
    size: [60, 60],
  },
  ComplexGateway: {
    label: "Complex gateway",
    shape: "gateway",
    incoming: true,
    outgoing: true,
    size: [60, 60],
  },
  DataObjectReference: { label: "Data object", shape: "data", size: [40, 60] },
  DataStoreReference: { label: "Data store", shape: "data", size: [60, 60] },
  TextAnnotation: { label: "Annotation", shape: "annotation", size: [180, 80] },
  Group: { label: "Group", shape: "group" },
  Participant: { label: "Pool", shape: "pool" },
  Lane: { label: "Swimlane", shape: "lane" },
  SequenceFlow: { label: "Sequence flow", shape: "connection" },
  MessageFlow: { label: "Message flow", shape: "connection" },
  Association: { label: "Association", shape: "connection" },
};
export function profile(element) {
  return (
    PROFILES[kind(element)] ||
    (is(element, "Task")
      ? PROFILES.Task
      : is(element, "SubProcess")
        ? PROFILES.SubProcess
        : is(element, "Event")
          ? PROFILES.IntermediateCatchEvent
          : null)
  );
}
export const hasDefinition = (e, name) =>
  (e?.eventDefinitions || []).some((d) => is(d, `${name}EventDefinition`));
// Event definitions BPMN 2.0 allows for each event position (OMG BPMN 2.0.2,
// tables 10.84-10.93). The editor offers exactly these.
export function eventOptions(e) {
  if (is(e, "StartEvent")) {
    const scope = e.$parent;
    if (is(scope, "SubProcess") && scope.triggeredByEvent)
      return [
        "Message",
        "Timer",
        "Signal",
        "Conditional",
        "Error",
        "Escalation",
        "Compensate",
      ];
    if (is(scope, "SubProcess")) return [""];
    return ["", "Message", "Timer", "Signal", "Conditional"];
  }
  if (is(e, "EndEvent")) {
    const options = [
      "",
      "Message",
      "Signal",
      "Error",
      "Escalation",
      "Terminate",
      "Compensate",
    ];
    if (is(e.$parent, "Transaction")) options.push("Cancel");
    return options;
  }
  if (is(e, "IntermediateThrowEvent"))
    return ["", "Message", "Signal", "Escalation", "Compensate", "Link"];
  if (is(e, "BoundaryEvent")) {
    const options = [
      "Timer",
      "Message",
      "Error",
      "Escalation",
      "Signal",
      "Conditional",
      "Compensate",
    ];
    if (is(e.attachedToRef, "Transaction")) options.push("Cancel");
    return options;
  }
  if (is(e, "IntermediateCatchEvent"))
    return ["Timer", "Message", "Signal", "Conditional", "Link"];
  return [];
}
// Interrupting applies to boundary events and event-subprocess starts. Error,
// cancel and compensation triggers always interrupt.
export function canInterrupt(e) {
  const fixed = ["Error", "Cancel", "Compensate"].some((d) =>
    hasDefinition(e, d),
  );
  if (is(e, "BoundaryEvent")) return !fixed;
  return (
    is(e, "StartEvent") &&
    is(e.$parent, "SubProcess") &&
    e.$parent.triggeredByEvent &&
    !fixed
  );
}
export const displayName = (e) =>
  is(e, "Group")
    ? e.categoryValueRef?.value || "Group"
    : e?.name ||
      (is(e, "TextAnnotation") ? e.text : "") ||
      profile(e)?.label ||
      kind(e);
export function sequenceError(source, target) {
  if (!is(source, "FlowNode") || !is(target, "FlowNode"))
    return "Sequence flows connect process steps.";
  if (source === target)
    return "Connect to another step; use a return flow for a loop.";
  if (source.$parent !== target.$parent)
    return "Sequence flows cannot cross pools or subprocess boundaries.";
  if (!profile(source)?.outgoing)
    return "End events have no outgoing sequence flows.";
  if (!profile(target)?.incoming)
    return "Start and boundary events have no incoming sequence flows.";
  if (source.triggeredByEvent || target.triggeredByEvent)
    return "Event subprocesses do not connect to sequence flows.";
  if (source.isForCompensation || target.isForCompensation)
    return "Compensation handlers are reached through a compensation boundary event, not sequence flows.";
  if (is(source, "IntermediateThrowEvent") && hasDefinition(source, "Link"))
    return "A link throw event continues at its paired link catch event; it has no outgoing sequence flow.";
  if (is(target, "IntermediateCatchEvent") && hasDefinition(target, "Link"))
    return "A link catch event continues from its paired link throw event; it has no incoming sequence flow.";
  if (is(target, "StartEvent") || is(target, "BoundaryEvent"))
    return "Start and boundary events have no incoming sequence flows.";
  if (
    is(source, "BoundaryEvent") &&
    source.eventDefinitions?.some((e) => is(e, "CompensateEventDefinition"))
  )
    return "Compensation boundary events use associations, not sequence flows.";
  if (
    is(source, "EventBasedGateway") &&
    !(is(target, "IntermediateCatchEvent") || is(target, "ReceiveTask"))
  )
    return "An event gateway must lead to catching events or receive tasks.";
  if (
    is(source, "EventBasedGateway") &&
    is(target, "IntermediateCatchEvent") &&
    !(target.eventDefinitions || []).some((e) =>
      [
        "MessageEventDefinition",
        "TimerEventDefinition",
        "SignalEventDefinition",
        "ConditionalEventDefinition",
      ].includes(kind(e)),
    )
  )
    return "An event gateway needs a message, timer, signal, or conditional catching event.";
  if ((source.outgoing || []).some((e) => e.targetRef === target))
    return "These steps are already connected.";
  return null;
}
export function messageError(source, target) {
  const allowed = (e) =>
    is(e, "Participant") || is(e, "Activity") || is(e, "Event");
  if (!allowed(source) || !allowed(target))
    return "Message flows connect pools, activities, or events.";
  const owner = (e) =>
    is(e, "Participant") ? e.processRef || e : processOf(e);
  if (!owner(source) || owner(source) === owner(target))
    return "Message flows must connect different pools.";
  if (
    is(source, "StartEvent") ||
    is(source, "IntermediateCatchEvent") ||
    is(source, "BoundaryEvent")
  )
    return "A catching event cannot send a message.";
  if (is(target, "EndEvent") || is(target, "IntermediateThrowEvent"))
    return "A throwing event cannot receive a message.";
  for (const e of [source, target])
    if (
      is(e, "Event") &&
      !(e.eventDefinitions || []).some((d) => is(d, "MessageEventDefinition"))
    )
      return "Choose a message event to connect an event with a message flow.";
  return null;
}
export function dimensions(element) {
  const p = profile(element);
  if (!p?.size) return [140, 80];
  if (p.shape === "task" || p.shape === "annotation") {
    const text = is(element, "TextAnnotation")
      ? element.text || ""
      : element.name || "";
    // The editor draws names in a 16px font with about 5 units of padding
    // per side. Wrap words the way the renderer does, widening the box
    // until the name fits on four lines, then make it tall enough.
    const words = text.split(/\s+/).filter(Boolean);
    const lines = (width) => {
      const room = (width - 10) / 9;
      let count = words.length ? 1 : 0,
        used = 0;
      for (const w of words) {
        const need = used ? used + 1 + w.length : w.length;
        if (used && need > room) {
          count += Math.ceil(w.length / room);
          used = w.length % room || room;
        } else if (!used && w.length > room) {
          count += Math.ceil(w.length / room) - 1;
          used = w.length % room || room;
        } else used = need;
      }
      return count;
    };
    let width = p.size[0];
    const longest = Math.max(0, ...words.map((w) => w.length));
    while (width < 280 && (lines(width) > 4 || longest * 9 + 10 > width))
      width += 20;
    const marker = is(element, "Task") ? 0 : 20;
    return [
      width,
      Math.max(
        p.size[1],
        Math.ceil((lines(width) * 20 + 20 + marker) / 20) * 20,
      ),
    ];
  }
  return p.size;
}
export function labelDimensions(text, connection = false) {
  const words = (text || "").split(/\s/);
  const longest = Math.max(0, ...words.map((w) => w.length));
  const minWidth = connection ? (text.length > 12 ? 120 : 80) : 120;
  const width = Math.min(
    280,
    Math.max(minWidth, Math.ceil((longest * 7 + 10) / 20) * 20),
  );
  return [
    width,
    Math.max(
      connection ? 20 : 40,
      Math.ceil(
        (Math.ceil((text.length + words.length * 0.3) / (width / 7)) * 16) / 10,
      ) * 10,
    ),
  ];
}
