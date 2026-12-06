import { BpmnModdle } from "bpmn-moddle";

export const is = (element, type) =>
  Boolean(element?.$instanceOf?.(`bpmn:${type}`));
export const kind = (element) => element?.$type?.replace("bpmn:", "") || "";
export const uid = (prefix = "Element") =>
  `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
export const moddle = BpmnModdle();
export const create = (type, attrs = {}, parent) => {
  const element = moddle.create(type.includes(":") ? type : `bpmn:${type}`, {
    id: uid(type.replace(":", "_")),
    ...attrs,
  });
  if (parent) element.$parent = parent;
  return element;
};
export const processes = (definitions) =>
  definitions.rootElements.filter((e) => is(e, "Process"));
export const collaboration = (definitions) =>
  definitions.rootElements.find((e) => is(e, "Collaboration"));
export function walk(definitions) {
  const result = [];
  function visit(e) {
    result.push(e);
    for (const property of [
      "rootElements",
      "participants",
      "messageFlows",
      "flowElements",
      "artifacts",
      "laneSets",
      "lanes",
      "dataInputAssociations",
      "dataOutputAssociations",
      "dataInputAssociation",
      "dataOutputAssociation",
    ]) {
      for (const child of e[property] || []) visit(child);
    }
    if (e.childLaneSet) visit(e.childLaneSet);
  }
  visit(definitions);
  return result;
}
export const find = (definitions, id) =>
  walk(definitions).find((e) => e.id === id);
export const scopeOf = (element) =>
  is(element, "Process") || is(element, "SubProcess")
    ? element
    : element?.$parent;
export function processOf(element) {
  let e = element;
  while (e && !is(e, "Process")) e = e.$parent;
  return e;
}
export function allLanes(scope) {
  const lanes = [];
  const visit = (set) => {
    for (const lane of set?.lanes || []) {
      lanes.push(lane);
      visit(lane.childLaneSet);
    }
  };
  for (const set of scope?.laneSets || []) visit(set);
  return lanes;
}
// Group membership: flow elements list category values; a Group holds one.
export const inGroup = (element, value) =>
  Boolean(value) &&
  Array.isArray(element?.categoryValueRef) &&
  element.categoryValueRef.includes(value);
export const groupValues = (element) =>
  Array.isArray(element?.categoryValueRef) ? element.categoryValueRef : [];
export const laneOf = (node) =>
  allLanes(node?.$parent).find((l) => l.flowNodeRef?.includes(node));
export async function parseXML(xml) {
  if (xml.length > 5_000_000)
    throw new Error("Choose a BPMN file smaller than 5 MB.");
  if (/<!DOCTYPE|<!ENTITY/i.test(xml))
    throw new Error(
      "BPMN files with document type or entity declarations are not supported.",
    );
  const result = await moddle.fromXML(xml);
  const definitions = result.rootElement;
  if (!is(definitions, "Definitions") || !processes(definitions).length)
    throw new Error("This file contains no BPMN process to edit.");
  const elements = walk(definitions);
  if (elements.length > 1500)
    throw new Error(
      "This diagram is too large for this editor (1,500 elements maximum).",
    );
  const unsupported = elements.find((e) =>
    ["Choreography", "Conversation", "GlobalTask"].includes(kind(e)),
  );
  if (unsupported)
    throw new Error(
      `${kind(unsupported)} diagrams are outside this editor’s process/collaboration profile.`,
    );
  const participants = collaboration(definitions)?.participants || [];
  const processRefs = participants.map((p) => p.processRef).filter(Boolean);
  if (new Set(processRefs).size !== processRefs.length)
    throw new Error(
      "This editor requires each visible pool to reference a distinct process.",
    );
  if (
    (participants.length &&
      processes(definitions).some((p) => !processRefs.includes(p))) ||
    (!participants.length && processes(definitions).length > 1)
  )
    throw new Error(
      "This document contains processes without distinct visible pools. Use a separate file or a pool for each process before importing.",
    );
  if (result.warnings.length)
    throw new Error(`Import needs attention: ${result.warnings[0].message}`);
  return definitions;
}
export async function serialize(definitions) {
  return (await moddle.toXML(definitions, { format: true })).xml;
}
export function addFlow(scope, source, target, attrs = {}) {
  const flow = create(
    "SequenceFlow",
    { sourceRef: source, targetRef: target, ...attrs },
    scope,
  );
  scope.get("flowElements").push(flow);
  source.get("outgoing").push(flow);
  target.get("incoming").push(flow);
  return flow;
}
export function removeFlow(flow) {
  const scope = flow.$parent;
  scope.flowElements = scope.flowElements.filter((e) => e !== flow);
  if (flow.sourceRef) {
    flow.sourceRef.outgoing = (flow.sourceRef.outgoing || []).filter(
      (e) => e !== flow,
    );
    if (flow.sourceRef.default === flow) flow.sourceRef.default = undefined;
  }
  if (flow.targetRef)
    flow.targetRef.incoming = (flow.targetRef.incoming || []).filter(
      (e) => e !== flow,
    );
}
export function assignLane(node, lane) {
  for (const old of allLanes(node.$parent))
    old.flowNodeRef = (old.flowNodeRef || []).filter((n) => n !== node);
  if (lane) lane.get("flowNodeRef").push(node);
}
