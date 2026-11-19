import { expect, it } from "vitest";
import {
  familyLawTemplates,
  familyLawTemplate,
} from "../src/domain/family-law";
import { processDocument } from "../src/domain/engine";
import { parseXML, walk, is } from "../src/domain/model";
import source from "../src/domain/family-law-data.json";
import { mkdirSync, writeFileSync } from "node:fs";

for (const item of familyLawTemplates) {
  it(`imports, arranges and preserves ${item.id}`, async () => {
    const doc = await processDocument(await familyLawTemplate(item.id));
    expect(doc.issues.filter((i) => i.severity === "error")).toEqual([]);
    const original = source.find((p) => p.id === item.id);
    const d = await parseXML(doc.xml);
    const elements = walk(d);
    for (const call of elements.filter(
      (e) => is(e, "CallActivity") && e.calledElement,
    )) {
      const [prefix, target] = call.calledElement.split(":");
      expect(
        d.$attrs[`xmlns:${prefix}`],
        "call reference namespace must be declared",
      ).toBe(d.targetNamespace);
      expect(familyLawTemplates.some((t) => t.id === target)).toBe(true);
    }
    expect(elements.filter((e) => is(e, "FlowNode"))).toHaveLength(
      original.nodes.length,
    );
    expect(elements.filter((e) => is(e, "SequenceFlow"))).toHaveLength(
      original.edges.length,
    );
    for (const node of original.nodes) {
      const actual = elements.find((e) => e.id === `${item.id}_${node.id}`);
      expect(actual.name).toBe(node.text);
      expect(
        elements.find((e) => is(e, "Lane") && e.flowNodeRef?.includes(actual))
          ?.name,
      ).toBe(node.owner);
    }
    for (const [index, edge] of original.edges.entries()) {
      const actual = elements.find((e) => e.id === `${item.id}_F${index}`);
      expect([
        actual.sourceRef.id,
        actual.targetRef.id,
        actual.name || "",
      ]).toEqual([
        `${item.id}_${edge.source}`,
        `${item.id}_${edge.target}`,
        edge.label,
      ]);
    }
    const again = await processDocument(doc.xml);
    expect(again.issues.filter((i) => i.severity === "error")).toEqual([]);
    if (process.env.EXPORT_FAMILY_LAW) {
      mkdirSync("examples/family-law", { recursive: true });
      writeFileSync(`examples/family-law/${item.id}.bpmn`, doc.xml);
    }
  }, 30000);
}

it("preserves declared call reference namespaces through editing and export", async () => {
  const doc = await processDocument(await familyLawTemplate("B00"));
  const edited = await processDocument(doc.xml, {
    type: "update",
    id: "B00_intake",
    field: "name",
    value: "Review the enquiry",
  });
  const d = await parseXML(edited.xml);
  expect(d.$attrs["xmlns:familylaw"]).toBe(d.targetNamespace);
  expect(walk(d).find((e) => e.id === "B00_intake").calledElement).toBe(
    "familylaw:B01",
  );
});
