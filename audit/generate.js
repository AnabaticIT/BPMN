import { processDocument } from "../src/domain/engine";
import { template } from "../src/domain/templates";
// Deterministic PRNG
export function rng(seed) {
  let s = seed >>> 0;
  return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32;
}
const pick = (r, a) => a[Math.floor(r() * a.length)];
export async function randomDiagram(seed, steps = 25) {
  const r = rng(seed);
  let state = await processDocument(await template("Purchase approval"));
  const log = [];
  let failures = [];
  for (let i = 0; i < steps; i++) {
    const els = state.elements;
    const flowNodes = els.filter(
      (e) => e.isFlowNode && e.kind !== "BoundaryEvent",
    );
    const gateways = els.filter(
      (e) => e.isGateway && e.kind !== "EventBasedGateway",
    );
    const seqs = els.filter((e) => e.kind === "SequenceFlow");
    const activities = els.filter((e) => e.isActivity);
    const roll = r();
    let action;
    if (roll < 0.25 && seqs.length)
      action = {
        type: "add",
        id: pick(r, seqs).id,
        kind: pick(r, [
          "Task",
          "Task",
          "ExclusiveGateway",
          "IntermediateCatchEvent",
          "IntermediateThrowEvent",
        ]),
      };
    else if (roll < 0.4 && gateways.length)
      action = { type: "branch", id: pick(r, gateways).id };
    else if (roll < 0.5) {
      const n = pick(r, flowNodes);
      if (n.connectTargets.length)
        action = {
          type: "connect",
          id: n.id,
          target: pick(r, n.connectTargets).id,
        };
    } else if (roll < 0.58)
      action = { type: "add", id: pick(r, flowNodes).id, kind: "Lane" };
    else if (roll < 0.7) {
      const n = pick(r, flowNodes);
      if (n.lanes.length > 1)
        action = {
          type: "update",
          id: n.id,
          field: "lane",
          value: pick(r, n.lanes).id,
        };
    } else if (roll < 0.76 && activities.length)
      action = {
        type: "add",
        id: pick(r, activities).id,
        kind: "BoundaryEvent",
      };
    else if (roll < 0.82 && seqs.length)
      action = { type: "add", id: pick(r, seqs).id, kind: "SubProcess" };
    else if (roll < 0.86)
      action = {
        type: "add",
        id: pick(r, flowNodes).id,
        kind: pick(r, ["DataObjectReference", "TextAnnotation"]),
      };
    else if (roll < 0.9)
      action = { type: "add", id: pick(r, flowNodes).id, kind: "Participant" };
    else if (roll < 0.95) {
      const n = pick(r, flowNodes);
      if (n.messageTargets?.length)
        action = {
          type: "connect",
          connection: "message",
          id: n.id,
          target: pick(r, n.messageTargets).id,
        };
    } else {
      const b = els.filter((e) => e.kind === "BoundaryEvent");
      const n = b.length ? pick(r, b) : null;
      if (n && n.connectTargets.length)
        action = {
          type: "connect",
          id: n.id,
          target: pick(r, n.connectTargets).id,
        };
    }
    if (!action) continue;
    try {
      state = await processDocument(state.xml, action);
      log.push(action);
    } catch (e) {
      const msg = String(e.message);
      if (/layout|route/i.test(msg)) failures.push({ action, msg });
    }
  }
  return { xml: state.xml, log, failures, issues: state.issues };
}
