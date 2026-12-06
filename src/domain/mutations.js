import {
  inGroup,
  groupValues,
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
import {
  canInterrupt,
  eventOptions,
  hasDefinition,
  profile,
  sequenceError,
  messageError,
} from "./rules";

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
const rootOf = (element) => {
  let root = element;
  while (root.$parent) root = root.$parent;
  return root;
};
// Replace a moddle object with another type, keeping every property both
// types define and every reference to it.
function replaceType(definitions, selected, type) {
  const replacement = create(type, {}, selected.$parent);
  const target = replacement.$descriptor.propertiesByName;
  for (const property of selected.$descriptor.properties) {
    const name = property.name;
    if (name === "$type" || !target[name]) continue;
    const value = selected[name];
    if (value === undefined || (Array.isArray(value) && !value.length))
      continue;
    replacement[name] = value;
    for (const child of Array.isArray(value) ? value : [value])
      if (child?.$parent === selected) child.$parent = replacement;
  }
  const scope = selected.$parent;
  for (const lane of allLanes(scope))
    lane.flowNodeRef = (lane.flowNodeRef || []).map((n) =>
      n === selected ? replacement : n,
    );
  for (const e of walk(definitions)) {
    if (e.attachedToRef === selected) e.attachedToRef = replacement;
    if (e.sourceRef === selected) e.sourceRef = replacement;
    if (e.targetRef === selected) e.targetRef = replacement;
    if (Array.isArray(e.sourceRef))
      e.sourceRef = e.sourceRef.map((n) => (n === selected ? replacement : n));
  }
  scope.flowElements = scope.flowElements.map((n) =>
    n === selected ? replacement : n,
  );
  return replacement;
}
function linkName(element) {
  return element.name || "Link";
}
function setLinkDefinition(event) {
  eventDefinition(event, "Link");
  event.eventDefinitions[0].name = linkName(event);
}
// Turning a sequence-flow event into a link event keeps the process the same:
// the flows it can no longer carry move to a new paired link event.
function convertToLink(selected, scope) {
  const lane = laneOf(selected);
  if (is(selected, "IntermediateThrowEvent")) {
    const targets = (selected.outgoing || []).map((f) => [f.targetRef, f]);
    for (const [, f] of targets) removeFlow(f);
    setLinkDefinition(selected);
    if (!targets.length) return;
    const partner = create(
      "IntermediateCatchEvent",
      { name: linkName(selected) },
      scope,
    );
    scope.flowElements.push(partner);
    assignLane(partner, lane);
    setLinkDefinition(partner);
    for (const [target, f] of targets)
      addFlow(scope, partner, target, {
        name: f.name,
        conditionExpression: f.conditionExpression,
      });
    return;
  }
  const sources = (selected.incoming || []).map((f) => [f.sourceRef, f]);
  const defaults = sources.filter(([s, f]) => s.default === f);
  for (const [, f] of sources) removeFlow(f);
  setLinkDefinition(selected);
  if (!sources.length) return;
  const partner = create(
    "IntermediateThrowEvent",
    { name: linkName(selected) },
    scope,
  );
  scope.flowElements.push(partner);
  assignLane(partner, lane);
  setLinkDefinition(partner);
  for (const [source, f] of sources) {
    const flow = addFlow(scope, source, partner, {
      name: f.name,
      conditionExpression: f.conditionExpression,
    });
    if (defaults.some(([, d]) => d === f)) source.default = flow;
  }
}
// A data input association needs a target inside its owner: a placeholder
// property for an activity, or a data input for a throw event.
function inputAssociation(owner, data) {
  let target;
  if (is(owner, "Activity")) {
    target = (owner.properties || []).find(
      (p) => p.name === "__targetRef_placeholder",
    );
    if (!target) {
      target = create("Property", { name: "__targetRef_placeholder" }, owner);
      owner.get("properties").push(target);
    }
  } else {
    target = create("DataInput", { name: data.name || "Input" }, owner);
    owner.get("dataInputs").push(target);
  }
  const link = create(
    "DataInputAssociation",
    { sourceRef: [data], targetRef: target },
    owner,
  );
  owner
    .get(
      is(owner, "Activity") ? "dataInputAssociations" : "dataInputAssociation",
    )
    .push(link);
  return link;
}
function outputAssociation(owner, data) {
  const link = create("DataOutputAssociation", { targetRef: data }, owner);
  owner
    .get(
      is(owner, "Activity")
        ? "dataOutputAssociations"
        : "dataOutputAssociation",
    )
    .push(link);
  return link;
}
const dataOwner = (association) => association.$parent;
const dataOf = (association) =>
  is(association, "DataInputAssociation")
    ? association.sourceRef?.[0]
    : association.targetRef;
function removeDataAssociation(association) {
  const owner = dataOwner(association);
  for (const name of [
    "dataInputAssociations",
    "dataOutputAssociations",
    "dataInputAssociation",
    "dataOutputAssociation",
  ])
    if (owner[name]) owner[name] = owner[name].filter((a) => a !== association);
  if (is(association, "DataInputAssociation")) {
    const target = association.targetRef;
    if (owner.dataInputs)
      owner.dataInputs = owner.dataInputs.filter((d) => d !== target);
  }
}
function addCompensationHandler(boundary, scope) {
  const host = boundary.attachedToRef;
  const handler = create(
    "Task",
    { name: `Undo ${host.name || "activity"}`, isForCompensation: true },
    scope,
  );
  scope.flowElements.push(handler);
  assignLane(handler, laneOf(host));
  scope.get("artifacts").push(
    create(
      "Association",
      {
        sourceRef: boundary,
        targetRef: handler,
        associationDirection: "One",
      },
      scope,
    ),
  );
  return handler;
}
function groupValue(definitions, name) {
  const category = create("Category", { name: "Groups" }, definitions);
  const value = create("CategoryValue", { value: name }, category);
  category.get("categoryValue").push(value);
  definitions.rootElements.push(category);
  return value;
}
const groupsOf = (scope) =>
  (scope?.artifacts || []).filter((a) => is(a, "Group"));
function removeGroupIfEmpty(definitions, value) {
  if (!value) return;
  if (walk(definitions).some((e) => inGroup(e, value))) return;
  for (const e of walk(definitions))
    if (e.artifacts)
      e.artifacts = e.artifacts.filter(
        (a) => !(is(a, "Group") && a.categoryValueRef === value),
      );
  for (const root of definitions.rootElements.filter((r) => is(r, "Category")))
    root.categoryValue = (root.categoryValue || []).filter((v) => v !== value);
  definitions.rootElements = definitions.rootElements.filter(
    (r) => !is(r, "Category") || r.categoryValue?.length,
  );
}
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
      if (type === "Group") {
        assert(
          is(selected, "FlowNode") && !is(selected, "BoundaryEvent"),
          "Select a step to start a group around it.",
        );
        const value = groupValue(definitions, "Group");
        const group = create("Group", { categoryValueRef: value }, scope);
        scope.get("artifacts").push(group);
        for (const old of groupValues(selected))
          if (groupsOf(scope).some((g) => g.categoryValueRef === old)) {
            selected.categoryValueRef = [];
            removeGroupIfEmpty(definitions, old);
          }
        selected.categoryValueRef = [value];
        return group.id;
      }
      if (type === "EventSubProcess") {
        assert(
          is(scope, "Process") || is(scope, "SubProcess"),
          "Select a step inside a process.",
        );
        const node = create(
          "SubProcess",
          { name: "Event subprocess", triggeredByEvent: true },
          scope,
        );
        const start = create(
            "StartEvent",
            { name: "Message received", isInterrupting: true },
            node,
          ),
          handle = create("Task", { name: "Handle event" }, node),
          end = create("EndEvent", { name: "Handled" }, node);
        node.get("flowElements").push(start, handle, end);
        eventDefinition(start, "Message");
        addFlow(node, start, handle);
        addFlow(node, handle, end);
        scope.get("flowElements").push(node);
        assignLane(
          node,
          laneOf(selected) ||
            allLanes(scope).find((l) => !l.childLaneSet?.lanes?.length),
        );
        return node.id;
      }
      if (type === "BoundaryEvent") {
        assert(
          is(selected, "Activity"),
          "Select a task or subprocess to attach a boundary event.",
        );
        // A boundary event lives beside its activity, not inside it.
        const host = selected.$parent;
        const count = host.flowElements.filter(
          (e) => e.attachedToRef === selected,
        ).length;
        assert(
          count < 2,
          "This activity already has two boundary events; split handlers into a subprocess.",
        );
        const e = create(
          type,
          { name: "Timeout", attachedToRef: selected, cancelActivity: true },
          host,
        );
        eventDefinition(e, "Timer");
        e.eventDefinitions[0].timeDuration = create(
          "FormalExpression",
          { body: "PT1H" },
          e.eventDefinitions[0],
        );
        host.flowElements.push(e);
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
      if (type === "DataStoreReference") {
        const store = create(
          "DataStore",
          { name: action.name || "Data store" },
          definitions,
        );
        definitions.rootElements.push(store);
        node.dataStoreRef = store;
      }
      if (type === "IntermediateCatchEvent") {
        eventDefinition(node, "Timer");
        node.eventDefinitions[0].timeDuration = create(
          "FormalExpression",
          { body: "PT1H" },
          node.eventDefinitions[0],
        );
      }
      if (type === "SubProcess" || type === "Transaction") {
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
      if (is(node, "DataObjectReference") || is(node, "DataStoreReference")) {
        // Data connects through data associations: an activity or catch
        // event writes it, a throw event reads it.
        if (is(selected, "Activity") || is(selected, "CatchEvent"))
          outputAssociation(selected, node);
        else if (is(selected, "ThrowEvent")) inputAssociation(selected, node);
        return node.id;
      }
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
        else if (is(selected, "Group")) {
          if (selected.categoryValueRef)
            selected.categoryValueRef.value = action.value;
        } else selected.name = action.value;
        if (hasDefinition(selected, "Link")) {
          // Paired link events share a name; renaming one renames the pair.
          const old = selected.eventDefinitions[0].name;
          for (const e of scope.flowElements || [])
            if (
              e !== selected &&
              hasDefinition(e, "Link") &&
              e.eventDefinitions[0].name === old
            ) {
              e.name = action.value;
              e.eventDefinitions[0].name = action.value || "Link";
            }
          selected.eventDefinitions[0].name = action.value || "Link";
        }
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
        const families = [
          [
            "Task",
            "UserTask",
            "ServiceTask",
            "ManualTask",
            "SendTask",
            "ReceiveTask",
            "BusinessRuleTask",
            "ScriptTask",
            "CallActivity",
          ],
          ["SubProcess", "Transaction", "AdHocSubProcess"],
          [
            "ExclusiveGateway",
            "ParallelGateway",
            "InclusiveGateway",
            "EventBasedGateway",
            "ComplexGateway",
          ],
        ];
        const family = families.find((f) => f.includes(kind(selected))) || [];
        assert(family.includes(action.value), "Choose a compatible BPMN type.");
        assert(
          !(selected.triggeredByEvent && action.value !== "SubProcess"),
          "An event subprocess stays a subprocess.",
        );
        if (action.value === kind(selected)) return selected.id;
        const replacement = replaceType(definitions, selected, action.value);
        if (["ParallelGateway", "EventBasedGateway"].includes(action.value)) {
          replacement.default = undefined;
          for (const f of replacement.outgoing || [])
            f.conditionExpression = undefined;
        }
        if (!is(replacement, "Transaction"))
          for (const e of replacement.$parent.flowElements)
            if (e.attachedToRef === replacement && hasDefinition(e, "Cancel"))
              eventDefinition(e, "Error");
        if (is(replacement, "EventBasedGateway"))
          for (const flow of replacement.outgoing || [])
            assert(
              !sequenceErrorIgnoringExisting(replacement, flow.targetRef),
              "An event gateway requires compatible catching events or receive tasks. Change its targets first.",
            );
        return replacement.id;
      }
      if (action.field === "event") {
        assert(is(selected, "Event"), "Select an event.");
        assert(
          eventOptions(selected).includes(action.value),
          is(selected, "StartEvent") && is(scope, "SubProcess")
            ? "A regular subprocess starts with a blank start event."
            : "This event definition is not legal for the selected event.",
        );
        if (action.value === "Link") {
          convertToLink(selected, scope);
          return selected.id;
        }
        if (action.value === "Compensate" && is(selected, "BoundaryEvent")) {
          assert(
            !selected.outgoing?.length,
            "A compensation boundary event has no outgoing sequence flows. Delete its outgoing connections first.",
          );
          eventDefinition(selected, "Compensate");
          selected.cancelActivity = true;
          if (
            !(scope.artifacts || []).some(
              (a) => is(a, "Association") && a.sourceRef === selected,
            )
          )
            addCompensationHandler(selected, scope);
          return selected.id;
        }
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
        if (["Error", "Cancel", "Compensate"].includes(action.value)) {
          if (is(selected, "BoundaryEvent")) selected.cancelActivity = true;
          if (is(selected, "StartEvent")) selected.isInterrupting = true;
        }
        // Leaving compensation removes the handler link it no longer uses.
        if (is(selected, "BoundaryEvent") && scope.artifacts)
          scope.artifacts = scope.artifacts.filter(
            (a) => !(is(a, "Association") && a.sourceRef === selected),
          );
      }
      if (action.field === "interrupting") {
        assert(canInterrupt(selected), "This event always interrupts.");
        if (is(selected, "BoundaryEvent"))
          selected.cancelActivity = Boolean(action.value);
        else selected.isInterrupting = Boolean(action.value);
      }
      if (action.field === "marker") {
        assert(is(selected, "Activity"), "Markers belong to activities.");
        assert(
          ["", "Loop", "Parallel", "Sequential"].includes(action.value),
          "Choose a loop or multi-instance marker.",
        );
        selected.loopCharacteristics =
          action.value === "Loop"
            ? create("StandardLoopCharacteristics", {}, selected)
            : action.value
              ? create(
                  "MultiInstanceLoopCharacteristics",
                  { isSequential: action.value === "Sequential" },
                  selected,
                )
              : undefined;
      }
      if (action.field === "group") {
        assert(
          is(selected, "FlowNode") && !is(selected, "BoundaryEvent"),
          "Only steps can join a group.",
        );
        const group = action.value ? find(definitions, action.value) : null;
        assert(
          !group || (is(group, "Group") && group.$parent === scope),
          "Choose a group in the same process.",
        );
        const previous = groupValues(selected).filter((v) =>
          groupsOf(scope).some((g) => g.categoryValueRef === v),
        );
        selected.categoryValueRef = group ? [group.categoryValueRef] : [];
        for (const v of previous)
          if (v !== group?.categoryValueRef) removeGroupIfEmpty(definitions, v);
      }
      if (action.field === "direction") {
        assert(
          is(selected, "DataInputAssociation") ||
            is(selected, "DataOutputAssociation"),
          "Select a data association.",
        );
        const owner = dataOwner(selected),
          data = dataOf(selected);
        const wantsInput = action.value === "input";
        if (wantsInput === is(selected, "DataInputAssociation"))
          return selected.id;
        assert(
          wantsInput
            ? is(owner, "Activity") || is(owner, "ThrowEvent")
            : is(owner, "Activity") || is(owner, "CatchEvent"),
          wantsInput
            ? "A catching event cannot read data."
            : "A throwing event cannot produce data.",
        );
        removeDataAssociation(selected);
        return (
          wantsInput
            ? inputAssociation(owner, data)
            : outputAssociation(owner, data)
        ).id;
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
      if (
        is(selected, "DataInputAssociation") ||
        is(selected, "DataOutputAssociation")
      ) {
        removeDataAssociation(selected);
        return null;
      }
      if (is(selected, "Group")) {
        const value = selected.categoryValueRef;
        for (const e of walk(definitions))
          if (inGroup(e, value))
            e.categoryValueRef = e.categoryValueRef.filter((v) => v !== value);
        selected.$parent.artifacts = selected.$parent.artifacts.filter(
          (a) => a !== selected,
        );
        removeGroupIfEmpty(definitions, value);
        return null;
      }
      const affectedGroups = [
        ...new Set(
          walk(definitions)
            .filter((e) => e === selected || e.$parent === selected)
            .flatMap((e) => groupValues(e)),
        ),
      ];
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
      for (const e of walk(definitions))
        if (
          (is(e, "DataInputAssociation") || is(e, "DataOutputAssociation")) &&
          removed.has(dataOf(e))
        )
          removeDataAssociation(e);
      for (const value of affectedGroups)
        removeGroupIfEmpty(definitions, value);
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
