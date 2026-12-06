import {
  inGroup,
  allLanes,
  collaboration,
  is,
  kind,
  laneOf,
  parseXML,
  serialize,
  walk,
} from "./model";
import { layout } from "./layout";
import { mutate } from "./mutations";
import {
  canInterrupt,
  displayName,
  eventOptions,
  hasDefinition,
  messageError,
  profile,
  sequenceError,
} from "./rules";
import { validate } from "./validation";

export async function processDocument(xml, action) {
  let definitions = await parseXML(xml);
  const selectedId = action ? mutate(definitions, action) : undefined;
  // Rehydrate references and strip unset optional properties before traversal.
  if (action) {
    definitions.diagrams = [];
    definitions = await parseXML(await serialize(definitions));
  }
  const geometry = layout(definitions);
  const issues = await validate(definitions, geometry);
  const resultXML = await serialize(definitions);
  const dataAssociation = (e) =>
    is(e, "DataInputAssociation") || is(e, "DataOutputAssociation");
  const elements = walk(definitions)
    .filter((e) => profile(e) || dataAssociation(e))
    .map((e) => ({
      id: e.id,
      kind: kind(e),
      label: displayName(e),
      name: e.name || e.text || "",
      documentation: e.documentation?.map((d) => d.text).join("\n") || "",
      lane: laneOf(e)?.id || "",
      lanes: allLanes(e.$parent)
        .filter(
          (l) => !is(e, "BoundaryEvent") && !l.childLaneSet?.lanes?.length,
        )
        .map((l) => ({ id: l.id, name: l.name || "Unnamed lane" })),
      incoming: (e.incoming || []).map((f) => ({
        id: f.id,
        name: displayName(f.sourceRef),
      })),
      outgoing: (e.outgoing || []).map((f) => ({
        id: f.id,
        name: displayName(f.targetRef),
      })),
      condition: e.conditionExpression?.body || "",
      default: e.sourceRef?.default === e,
      canDefault:
        is(e, "SequenceFlow") &&
        (is(e.sourceRef, "Activity") ||
          ["ExclusiveGateway", "InclusiveGateway", "ComplexGateway"].includes(
            kind(e.sourceRef),
          )),
      canCondition:
        is(e, "SequenceFlow") &&
        !["ParallelGateway", "EventBasedGateway"].includes(kind(e.sourceRef)),
      event:
        e.eventDefinitions?.[0]?.$type
          ?.replace("bpmn:", "")
          .replace("EventDefinition", "") || "",
      timer:
        e.eventDefinitions?.find((d) => is(d, "TimerEventDefinition"))
          ?.timeDuration?.body || "",
      isTask: is(e, "Task") || is(e, "CallActivity"),
      isSubProcess: is(e, "SubProcess"),
      eventSubprocess: Boolean(e.triggeredByEvent),
      eventOptions: is(e, "Event") ? eventOptions(e) : [],
      canInterrupt: canInterrupt(e),
      interrupting: is(e, "BoundaryEvent")
        ? e.cancelActivity !== false
        : e.isInterrupting !== false,
      marker: is(e.loopCharacteristics, "StandardLoopCharacteristics")
        ? "Loop"
        : is(e.loopCharacteristics, "MultiInstanceLoopCharacteristics")
          ? e.loopCharacteristics.isSequential
            ? "Sequential"
            : "Parallel"
          : "",
      forCompensation: Boolean(e.isForCompensation),
      link: hasDefinition(e, "Link"),
      group:
        (e.$parent?.artifacts || []).find(
          (g) => is(g, "Group") && inGroup(e, g.categoryValueRef),
        )?.id || "",
      groups: is(e, "FlowNode")
        ? (e.$parent?.artifacts || [])
            .filter((g) => is(g, "Group"))
            .map((g) => ({ id: g.id, name: displayName(g) }))
        : [],
      isDataAssociation: dataAssociation(e),
      direction: is(e, "DataInputAssociation") ? "input" : "output",
      isGateway: is(e, "Gateway"),
      isEvent: is(e, "Event"),
      isFlowNode: is(e, "FlowNode"),
      isActivity: is(e, "Activity"),
      blankStartOnly:
        is(e, "StartEvent") &&
        is(e.$parent, "SubProcess") &&
        !e.$parent.triggeredByEvent,
      scope: e.$parent?.id,
      source: e.sourceRef?.id,
      target: e.targetRef?.id,
      connectTargets: is(e, "FlowNode")
        ? walk(e.$parent)
            .filter((t) => is(t, "FlowNode") && !sequenceError(e, t))
            .map((t) => ({ id: t.id, name: displayName(t) }))
        : [],
      messageTargets: collaboration(definitions)
        ? walk(definitions)
            .filter((t) => t !== e && !messageError(e, t))
            .map((t) => ({ id: t.id, name: displayName(t) }))
        : [],
    }));
  return {
    xml: resultXML,
    elements,
    issues,
    selectedId,
    counts: {
      lanes: elements.filter((e) => e.kind === "Lane").length,
      steps: elements.filter((e) => e.isFlowNode).length,
    },
  };
}
