import { test, expect } from "@playwright/test";
import { expandedProcess } from "../fixtures/expanded-process";
import { serialize } from "../../src/domain/model";

test("imports, edits, exports and reloads a complete expanded process with aligned runs", async ({
  page,
}, testInfo) => {
  test.setTimeout(90000);
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (["warning", "error"].includes(message.type()))
      errors.push(message.text());
  });
  await page.setViewportSize({ width: 2200, height: 1100 });
  await page.goto("/");
  await expect(page.locator(".canvas-heading p")).toContainText("7 steps");
  await page.locator("input[type=file]").setInputFiles({
    name: "Expanded process.bpmn",
    mimeType: "application/xml",
    buffer: Buffer.from(await serialize(expandedProcess())),
  });
  const ready = async () => {
    await expect(page.locator(".canvas-heading p")).toContainText("136 steps", {
      timeout: 30000,
    });
    await expect(page.getByText("Arranging process…")).toHaveCount(0, {
      timeout: 30000,
    });
    await expect(page.getByRole("alert")).toHaveCount(0);
  };
  const checkAlignment = async () => {
    const result = await page.evaluate(() => {
      const library = JSON.parse(localStorage.getItem("bpmn-studio:v1"));
      const xml = new DOMParser().parseFromString(
        library.documents.find((d) => d.id === library.active).xml,
        "application/xml",
      );
      const list = (name) => [...xml.getElementsByTagNameNS("*", name)];
      const shapes = new Map(
        list("BPMNShape").map((s) => {
          const r = s.getElementsByTagNameNS("*", "Bounds")[0];
          return [
            s.getAttribute("bpmnElement"),
            Object.fromEntries(
              ["x", "y", "width", "height"].map((k) => [
                k,
                Number(r.getAttribute(k)),
              ]),
            ),
          ];
        }),
      );
      const flows = list("sequenceFlow"),
        lane = new Map();
      for (const l of list("lane"))
        for (const ref of l.getElementsByTagNameNS("*", "flowNodeRef"))
          lane.set(ref.textContent, l.id);
      const breaks = [];
      for (const f of flows) {
        const from = f.getAttribute("sourceRef"),
          to = f.getAttribute("targetRef"),
          a = shapes.get(from),
          b = shapes.get(to);
        if (
          lane.get(from) !== lane.get(to) ||
          flows.filter((e) => e.getAttribute("sourceRef") === from).length !==
            1 ||
          flows.filter((e) => e.getAttribute("targetRef") === to).length !==
            1 ||
          a.x >= b.x
        )
          continue;
        if (a.y + a.height / 2 !== b.y + b.height / 2) breaks.push(f.id);
      }
      return {
        breaks,
        flows: flows.length,
        stages: list("subProcess").length,
        lanes: list("lane").length,
      };
    });
    expect(result).toEqual({ breaks: [], flows: 159, stages: 8, lanes: 17 });
  };
  await ready();
  await checkAlignment();
  await expect(page).toHaveTitle(/BPMN Studio/);
  await expect(page.locator("vite-error-overlay")).toHaveCount(0);
  const name = page.getByRole("textbox", { name: "Name", exact: true });
  await name.fill("Updated step after importing the complete process");
  await page.getByRole("textbox", { name: "Documentation" }).click();
  await ready();
  await checkAlignment();
  await page.screenshot({
    path: testInfo.outputPath("complete-expanded-desktop.png"),
  });
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const downloadEvent = page.waitForEvent("download");
  await page.getByRole("button", { name: /Validated BPMN/ }).click();
  const stream = await (await downloadEvent).createReadStream(),
    chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  await page
    .locator("input[type=file]")
    .setInputFiles({
      name: "Reimported expanded process.bpmn",
      mimeType: "application/xml",
      buffer: Buffer.concat(chunks),
    });
  await ready();
  await checkAlignment();
  await page.reload();
  await ready();
  await checkAlignment();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Close properties" }).click();
  await expect(
    page.getByRole("button", { name: "Export", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: testInfo.outputPath("complete-expanded-mobile.png"),
  });
  expect(errors).toEqual([]);
});
