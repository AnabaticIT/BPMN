import {
  addFlow,
  allLanes,
  assignLane,
  collaboration,
  create,
  find,
  is,
  kind,
  laneOf,
  processes,
  processOf,
  removeFlow,
  scopeOf,
  walk,
} from "./model";
import { addLane } from "./templates";
import { profile, sequenceError, messageError } from "./rules";

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};
const eventDefinition = (element, name) => {
  element.eventDefinitions = name
    ? [create(`${name}EventDefinition`, {}, element)]
    : [];
  if (["Message", "Signal", "Error", "Escalation"].includes(name)) {
    let root = element;
    while (root.$parent) root = root.$parent;
    const attrs = { name: element.name || name };
    if (name === "Error") attrs.errorCode = "ERROR";
    if (name === "Escalation") attrs.escalationCode = "ESCALATION";
    const definition = create(name, attrs, root);
    root.get("rootElements").push(definition);
    element.eventDefinitions[0][`${name[0].toLowerCase()}${name.slice(1)}Ref`] =
      definition;
  }
};
export function mutate(definitions, action) {
  const selected = find(definitions, action.id);
  const scope = is(selected, "Participant")
    ? selected.processRef
    : is(selected, "Lane")
      ? processOf(selected)
      : scopeOf(selected) || processes(definitions)[0];
  switch (action.type) {
    case "add": {
      const type = action.kind;
      if (type === "Participant") {
        let c = collaboration(definitions);
        if (!c) {
          c = create("Collaboration", {}, definitions);
          definitions.rootElements.push(c);
          for (const p of processes(definitions))
            c.get("participants").push(
              create(
                "Participant",
                { name: p.name || "Process", processRef: p },
                c,
              ),
            );
        }
        const p = create(
          "Process",
          { name: "New process", isExecutable: false },
          definitions,
        );
        definitions.rootElements.push(p);
        const pool = create(
          "Participant",
          { name: "New pool", processRef: p },
          c,
        );
        c.get("participants").push(pool);
        addLane(p, "Team");
        return pool.id;
      }
      assert(scope, "Select a process or pool first.");
      if (type === "Lane") {
        assert(
          is(scope, "Process") || is(scope, "SubProcess"),
          "Select an element inside the pool.",
        );
        return addLane(scope, `Lane ${allLanes(scope).length + 1}`).id;
      }
      if (type === "BoundaryEvent") {
        assert(
          is(selected, "Activity"),
          "Select a task or subprocess to attach a boundary event.",
        );
        const count = scope.flowElements.filter(
          (e) => e.attachedToRef === selected,
        ).length;
        assert(
          count < 2,
          "This activity already has two boundary events; split handlers into a subprocess.",
        );
        const e = create(
          type,
          { name: "Timeout", attachedToRef: selected, cancelActivity: true },
          scope,
        );
        eventDefinition(e, "Timer");
        e.eventDefinitions[0].timeDuration = create(
          "FormalExpression",
          { body: "PT1H" },
          e.eventDefinitions[0],
        );
        scope.flowElements.push(e);
        assignLane(e, laneOf(selected));
        return e.id;
      }
      assert(
        profile({ $type: `bpmn:${type}` }),
        "This BPMN type is not available.",
      );
      const attributes = {
        name: action.name || profile({ $type: `bpmn:${type}` }).label,
      };
      if (type === "TextAnnotation") {
        attributes.text = "Add a note";
        delete attributes.name;
      }
      const node = create(type, attributes, scope);
      if (type === "DataObjectReference") {
        const data = create("DataObject", {}, scope);
        scope.get("flowElements").push(data);
        node.dataObjectRef = data;
      }
      if (type === "IntermediateCatchEvent") {
        eventDefinition(node, "Timer");
        node.eventDefinitions[0].timeDuration = create(
          "FormalExpression",
          { body: "PT1H" },
          node.eventDefinitions[0],
        );
      }
      if (type === "SubProcess") {
        const start = create("StartEvent", { name: "Start" }, node),
          end = create("EndEvent", { name: "Complete" }, node);
        node.get("flowElements").push(start, end);
        addFlow(node, start, end);
      }
      const artifact = type === "TextAnnotation";
      scope.get(artifact ? "artifacts" : "flowElements").push(node);
      const lane = is(selected, "Lane")
        ? selected
        : laneOf(selected) ||
          allLanes(scope).find((l) => !l.childLaneSet?.lanes?.length);
      if (is(node, "FlowNode")) assignLane(node, lane);
      if (!is(node, "FlowNode")) {
        if (selected && is(selected, "FlowNode"))
          scope.get("artifacts").push(
            create(
              "Association",
              {
                sourceRef: selected,
                targetRef: node,
                associationDirection: "None",
              },
              scope,
            ),
          );
        return node.id;
      }
      // Explicit insertion points: a selected connection, step, lane, or subprocess.
      let before, after, original;
      if (is(selected, "SubProcess")) {
        after = selected.flowElements?.find((e) => is(e, "EndEvent"));
        original = after?.incoming?.[0];
        before = original?.sourceRef;
      } else if (is(selected, "SequenceFlow")) {
        original = selected;
        before = selected.sourceRef;
        after = selected.targetRef;
      } else if (is(selected, "EndEvent") && type !== "StartEvent") {
        original = selected.incoming?.[0];
        before = original?.sourceRef;
        after = selected;
      } else if (is(selected, "FlowNode") && !is(selected, "SubProcess")) {
        before = selected;
        if (selected.outgoing?.length === 1) {
          original = selected.outgoing[0];
          after = original.targetRef;
        }
      }
      if (type === "StartEvent") {
        before = undefined;
        original = undefined;
        after =
          is(selected, "FlowNode") && !is(selected, "StartEvent")
            ? selected
            : undefined;
      }
      assert(
        !(type === "EndEvent" && original),
        "Select a step without an outgoing connection to add an end event.",
      );
      const wasDefault = original && before?.default === original;
      if (original) removeFlow(original);
      if (before) {
        assert(!sequenceError(before, node), sequenceError(before, node));
        const f = addFlow(scope, before, node);
        if (original) {
          f.name = original.name;
          f.conditionExpression = original.conditionExpression;
          if (wasDefault) before.default = f;
        }
      }
      if (after && type !== "EndEvent") {
        assert(!sequenceError(node, after), sequenceError(node, after));
        addFlow(scope, node, after);
      }
      return node.id;
    }
    case "branch": {
      assert(
        is(selected, "Gateway") && !is(selected, "EventBasedGateway"),
        "Select an exclusive, inclusive, or parallel gateway to add a branch.",
      );
      const target = selected.outgoing?.[0]?.targetRef;
      const node = create("Task", { name: "Alternative step" }, scope);
      scope.flowElements.push(node);
      assignLane(node, laneOf(selected));
      const flow = addFlow(scope, selected, node, { name: "Alternative" });
      if (
        is(selected, "ExclusiveGateway") ||
        is(selected, "InclusiveGateway")
      ) {
        flow.conditionExpression = create(
          "FormalExpression",
          { body: "alternative = true" },
          flow,
        );
        if (!selected.default && selected.outgoing.length > 1)
          selected.default = selected.outgoing.find((f) => f !== flow);
        if (selected.default) selected.default.conditionExpression = undefined;
      }
      if (target && !sequenceError(node, target)) addFlow(scope, node, target);
      return node.id;
    }
    case "connect": {
      const target = find(definitions, action.target);
      assert(selected && target, "Select both ends of the connection.");
      if (action.connection === "message") {
        assert(!messageError(selected, target), messageError(selected, target));
        const c = collaboration(definitions);
        assert(c, "Message flows require pools.");
        assert(
          !c.messageFlows?.some(
            (f) => f.sourceRef === selected && f.targetRef === target,
          ),
          "These objects already have a message flow.",
        );
        const f = create(
          "MessageFlow",
          { sourceRef: selected, targetRef: target, name: "Message" },
          c,
        );
        c.get("messageFlows").push(f);
        return f.id;
      }
      assert(!sequenceError(selected, target), sequenceError(selected, target));
      return addFlow(selected.$parent, selected, target).id;
    }
    case "update": {
      assert(selected, "Select an element to edit.");
      if (action.field === "name") {
        if (is(selected, "TextAnnotation")) selected.text = action.value;
        else selected.name = action.value;
      }
      if (action.field === "documentation")
        selected.documentation = action.value
          ? [create("Documentation", { text: action.value }, selected)]
          : [];
      if (action.field === "lane") {
        assert(
          !is(selected, "BoundaryEvent"),
          "Boundary events inherit their activity’s lane.",
        );
        const lane = find(definitions, action.value);
        assert(
          !lane || allLanes(selected.$parent).includes(lane),
          "Choose a lane in the same process.",
        );
        assignLane(selected, lane);
        for (const boundary of selected.$parent.flowElements || [])
          if (boundary.attachedToRef === selected) assignLane(boundary, lane);
      }
      if (action.field === "condition") {
        assert(
          is(selected, "SequenceFlow"),
          "Conditions belong to sequence flows.",
        );
        assert(
          !is(selected.sourceRef, "ParallelGateway") &&
            !is(selected.sourceRef, "EventBasedGateway"),
          "This gateway does not allow sequence-flow conditions.",
        );
        selected.conditionExpression = action.value
          ? create("FormalExpression", { body: action.value }, selected)
          : undefined;
        if (action.value && selected.sourceRef.default === selected)
          selected.sourceRef.default = undefined;
      }
      if (action.field === "default") {
        assert(
          is(selected, "SequenceFlow") &&
            (is(selected.sourceRef, "Activity") ||
              is(selected.sourceRef, "ExclusiveGateway") ||
              is(selected.sourceRef, "InclusiveGateway") ||
              is(selected.sourceRef, "ComplexGateway")),
          "This source does not support a default flow.",
        );
        selected.sourceRef.default = action.value ? selected : undefined;
        if (action.value) selected.conditionExpression = undefined;
      }
      if (action.field === "kind") {
        const family = is(selected, "Task")
          ? [
              "Task",
              "UserTask",
              "ServiceTask",
              "ManualTask",
              "SendTask",
              "ReceiveTask",
              "BusinessRuleTask",
              "ScriptTask",
            ]
          : is(selected, "Gateway")
            ? [
                "ExclusiveGateway",
                "ParallelGateway",
                "InclusiveGateway",
                "EventBasedGateway",
              ]
            : [];
        assert(family.includes(action.value), "Choose a compatible BPMN type.");
        // Replace the moddle object, preserving all references, rather than mutating $type.
        const replacement = create(
          action.value,
          {
            id: selected.id,
            name: selected.name,
            incoming: selected.incoming || [],
            outgoing: selected.outgoing || [],
            documentation: selected.documentation || [],
          },
          selected.$parent,
        );
        if (
          selected.default &&
          !["ParallelGateway", "EventBasedGateway"].includes(action.value)
        )
          replacement.default = selected.default;
        for (const f of replacement.incoming) f.targetRef = replacement;
        for (const f of replacement.outgoing) {
          f.sourceRef = replacement;
          if (["ParallelGateway", "EventBasedGateway"].includes(action.value))
            f.conditionExpression = undefined;
        }
        for (const lane of allLanes(scope))
          lane.flowNodeRef = (lane.flowNodeRef || []).map((n) =>
            n === selected ? replacement : n,
          );
        for (const e of walk(definitions)) {
          if (e.attachedToRef === selected) e.attachedToRef = replacement;
          if (!is(e, "SequenceFlow")) {
            if (e.sourceRef === selected) e.sourceRef = replacement;
            if (e.targetRef === selected) e.targetRef = replacement;
          }
        }
        scope.flowElements = scope.flowElements.map((n) =>
          n === selected ? replacement : n,
        );
        if (is(replacement, "EventBasedGateway"))
          for (const flow of replacement.outgoing)
            assert(
              !sequenceErrorIgnoringExisting(replacement, flow.targetRef),
              "An event gateway requires compatible catching events or receive tasks. Change its targets first.",
            );
      }
      if (action.field === "event") {
        assert(is(selected, "Event"), "Select an event.");
        assert(
          !(
            is(selected, "StartEvent") &&
            is(scope, "SubProcess") &&
            !scope.triggeredByEvent &&
            action.value
          ),
          "A regular subprocess starts with a blank start event.",
        );
        assert(
          !["Compensate", "Link"].includes(action.value),
          "Create compensation and paired link-event structures in an external modeler before importing them.",
        );
        const allowed = is(selected, "StartEvent")
          ? ["", "Message", "Timer", "Signal", "Conditional"]
          : is(selected, "EndEvent")
            ? ["", "Message", "Signal", "Error", "Escalation", "Terminate"]
            : is(selected, "IntermediateThrowEvent")
              ? ["", "Message", "Signal", "Escalation", "Compensate"]
              : is(selected, "BoundaryEvent")
                ? [
                    "Timer",
                    "Message",
                    "Error",
                    "Escalation",
                    "Signal",
                    "Conditional",
                    "Cancel",
                    "Compensate",
                  ]
                : ["Timer", "Message", "Signal", "Conditional", "Link"];
        assert(
          allowed.includes(action.value),
          "This event definition is not legal for the selected event.",
        );
        assert(
          action.value !== "Cancel" ||
            is(selected.attachedToRef, "Transaction"),
          "Cancel boundary events require a transaction subprocess.",
        );
        eventDefinition(selected, action.value);
        if (action.value === "Timer")
          selected.eventDefinitions[0].timeDuration = create(
            "FormalExpression",
            { body: "PT1H" },
            selected.eventDefinitions[0],
          );
        if (action.value === "Conditional")
          selected.eventDefinitions[0].condition = create(
            "FormalExpression",
            { body: "condition = true" },
            selected.eventDefinitions[0],
          );
      }
      if (action.field === "timer") {
        const timer = selected.eventDefinitions?.find((e) =>
          is(e, "TimerEventDefinition"),
        );
        assert(timer, "Select a timer event.");
        assert(
          /^P(?=\d|T)(?:\d+(?:\.\d+)?Y)?(?:\d+(?:\.\d+)?M)?(?:\d+(?:\.\d+)?W)?(?:\d+(?:\.\d+)?D)?(?:T(?=\d)(?:\d+(?:\.\d+)?H)?(?:\d+(?:\.\d+)?M)?(?:\d+(?:\.\d+)?S)?)?$/.test(
            action.value,
          ),
          "Use an ISO 8601 duration, for example PT1H or P1D.",
        );
        timer.timeDuration = create(
          "FormalExpression",
          { body: action.value },
          timer,
        );
        timer.timeDate = undefined;
        timer.timeCycle = undefined;
      }
      return selected.id;
    }
    case "delete": {
      assert(selected, "Select an element to delete.");
      assert(!is(selected, "Process"), "Delete its pool to remove a process.");
      if (is(selected, "SequenceFlow")) {
        removeFlow(selected);
        return null;
      }
      if (is(selected, "Lane")) {
        const remaining = allLanes(scope).filter(
          (l) => l !== selected && !l.childLaneSet?.lanes?.length,
        );
        assert(
          !selected.childLaneSet?.lanes?.length,
          "Delete child lanes first.",
        );
        for (const node of [...(selected.flowNodeRef || [])])
          assignLane(node, remaining[0]);
        selected.$parent.lanes = selected.$parent.lanes.filter(
          (l) => l !== selected,
        );
        return null;
      }
      const removed = new Set([selected]);
      for (const e of walk(definitions)) {
        let p = e.$parent;
        while (p) {
          if (
            p === selected ||
            (is(selected, "Participant") && p === selected.processRef)
          )
            removed.add(e);
          p = p.$parent;
        }
      }
      for (const e of walk(definitions))
        if (e.attachedToRef && removed.has(e.attachedToRef)) removed.add(e);
      const incoming = selected.incoming || [],
        outgoing = selected.outgoing || [];
      const reconnect =
        is(selected, "FlowNode") &&
        !is(selected, "BoundaryEvent") &&
        incoming.length === 1 &&
        outgoing.length === 1
          ? [incoming[0].sourceRef, outgoing[0].targetRef]
          : null;
      const branch = reconnect
        ? {
            name: incoming[0].name,
            conditionExpression: incoming[0].conditionExpression,
          }
        : null;
      const wasDefault =
        reconnect && incoming[0].sourceRef.default === incoming[0];
      for (const e of walk(definitions)) {
        if (
          is(e, "SequenceFlow") &&
          (removed.has(e.sourceRef) || removed.has(e.targetRef))
        )
          removeFlow(e);
        if (e.flowElements)
          e.flowElements = e.flowElements.filter((n) => !removed.has(n));
        if (e.artifacts)
          e.artifacts = e.artifacts.filter(
            (n) =>
              !removed.has(n) &&
              !removed.has(n.sourceRef) &&
              !removed.has(n.targetRef),
          );
        if (e.messageFlows)
          e.messageFlows = e.messageFlows.filter(
            (n) =>
              !removed.has(n.sourceRef) &&
              !removed.has(n.targetRef) &&
              !removed.has(n),
          );
        if (e.flowNodeRef)
          e.flowNodeRef = e.flowNodeRef.filter((n) => !removed.has(n));
      }
      if (is(selected, "Participant")) {
        const c = collaboration(definitions);
        assert(c.participants.length > 1, "Keep at least one pool.");
        c.participants = c.participants.filter((p) => p !== selected);
        definitions.rootElements = definitions.rootElements.filter(
          (e) => e !== selected.processRef,
        );
      }
      if (reconnect && !sequenceError(...reconnect)) {
        const flow = addFlow(reconnect[0].$parent, ...reconnect, branch);
        if (wasDefault) reconnect[0].default = flow;
      }
      if (
        is(selected, "DataObjectReference") &&
        selected.dataObjectRef &&
        !walk(definitions).some(
          (e) => e !== selected && e.dataObjectRef === selected.dataObjectRef,
        )
      )
        scope.flowElements = scope.flowElements.filter(
          (e) => e !== selected.dataObjectRef,
        );
      return null;
    }
    default:
      throw new Error("Unknown editing action.");
  }
}
function sequenceErrorIgnoringExisting(source, target) {
  const outgoing = source.outgoing;
  source.outgoing = [];
  const error = sequenceError(source, target);
  source.outgoing = outgoing;
  return error;
}
