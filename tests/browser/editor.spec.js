import { test, expect } from "@playwright/test";
import { returnChain } from "../fixtures/return-chain";
import { serialize } from "../../src/domain/model";
async function ready(page, count = 7) {
  await expect(page.locator(".canvas-heading p")).toContainText(
    `${count} steps`,
  );
  await expect(page.getByText("Arranging process…")).toHaveCount(0);
  await expect(page.locator(".djs-shape").first()).toBeVisible();
}
test("insert, edit properties, move lane, undo/redo and persist without free placement", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await ready(page);
  const name = page.getByRole("textbox", { name: "Name", exact: true });
  await expect(name).toHaveValue("Review request");
  const selectedId = await page.locator(".inspector .element-id").innerText();
  const readBounds = () =>
    page.evaluate((id) => {
      const data = JSON.parse(localStorage.getItem("bpmn-studio:v1"));
      const xml = new DOMParser().parseFromString(
        data.documents[0].xml,
        "application/xml",
      );
      return (
        [...xml.getElementsByTagNameNS("*", "BPMNShape")].find(
          (e) => e.getAttribute("bpmnElement") === id,
        ).textContent +
        [...xml.getElementsByTagNameNS("*", "BPMNShape")].find(
          (e) => e.getAttribute("bpmnElement") === id,
        ).innerHTML
      );
    }, selectedId);
  const original = await readBounds();
  const shape = page.locator(
    `.djs-shape[data-element-id="${selectedId}"] .djs-visual`,
  );
  const box = await shape.boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 115, box.y + 130, { steps: 8 });
  await page.mouse.up();
  expect(await readBounds()).toBe(original);
  await page.getByRole("button", { name: "Fit diagram", exact: true }).click();
  await page
    .getByRole("button", { name: "Add next step", exact: true })
    .click();
  await ready(page, 8);
  await page
    .getByRole("textbox", { name: "Name", exact: true })
    .fill("Check budget");
  await page.getByRole("textbox", { name: "Documentation" }).click();
  await expect(
    page.getByRole("textbox", { name: "Name", exact: true }),
  ).toHaveValue("Check budget");
  await page
    .getByRole("combobox", { name: "Lane", exact: true })
    .selectOption({ label: "Finance" });
  await ready(page, 8);
  await expect(
    page.getByRole("combobox", { name: "Lane", exact: true }),
  ).toHaveValue(
    await page
      .getByRole("combobox", { name: "Lane", exact: true })
      .locator("option")
      .filter({ hasText: /^Finance$/ })
      .getAttribute("value"),
  );
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await ready(page, 8);
  await page.getByRole("button", { name: "Redo", exact: true }).click();
  await ready(page, 8);
  await page
    .getByRole("textbox", { name: "Diagram name" })
    .fill("Finance review flow");
  await page.reload();
  await ready(page, 8);
  await expect(page.getByRole("textbox", { name: "Diagram name" })).toHaveValue(
    "Finance review flow",
  );
  await page.getByRole("button", { name: "My diagrams", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Finance review flow");
  expect(errors).toEqual([]);
});
test("exports XML, SVG and PNG; import normalizes layout; invalid import preserves current diagram", async ({
  page,
}) => {
  await page.goto("/");
  await ready(page);
  for (const [name, extension] of [
    ["Validated BPMN", ".bpmn"],
    ["SVG image", ".svg"],
    ["PNG image", ".png"],
  ]) {
    await page.getByRole("button", { name: "Export", exact: true }).click();
    const downloadEvent = page.waitForEvent("download");
    await page.getByRole("button", { name: new RegExp(name) }).click();
    const download = await downloadEvent;
    expect(download.suggestedFilename().endsWith(extension)).toBe(true);
    expect(await download.failure()).toBeNull();
    if (extension === ".bpmn") {
      const stream = await download.createReadStream();
      let content = "";
      for await (const chunk of stream) content += chunk.toString();
      expect(content).toContain("BPMNDiagram");
      await page.locator("input[type=file]").setInputFiles({
        name: "Imported approval.bpmn",
        mimeType: "application/xml",
        buffer: Buffer.from(
          content.replace(/x="\d+"/g, 'x="0"').replace(/y="\d+"/g, 'y="0"'),
        ),
      });
      await ready(page);
      await expect(
        page.getByRole("textbox", { name: "Diagram name" }),
      ).toHaveValue("Imported approval");
    }
  }
  await page.locator("input[type=file]").setInputFiles({
    name: "bad.bpmn",
    mimeType: "application/xml",
    buffer: Buffer.from("<broken/>"),
  });
  await expect(page.getByRole("alert")).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Diagram name" })).toHaveValue(
    "Imported approval",
  );
});
test("branches and navigable validation, blank diagrams and local library", async ({
  page,
}) => {
  await page.goto("/");
  await ready(page);
  await page
    .locator(
      '.djs-shape[data-element-id^="ExclusiveGateway_"]:not([data-element-id$="_label"]) .djs-hit',
    )
    .click();
  await page.getByRole("button", { name: "Add branch", exact: true }).click();
  await ready(page, 8);
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Validate", exact: true }).click();
  await expect(page.getByText("Process checks passed")).toBeVisible();
  await page.getByRole("button", { name: "New diagram", exact: true }).click();
  await page.getByRole("button", { name: /Blank process/ }).click();
  await ready(page, 2);
  await page.getByRole("button", { name: "My diagrams", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText("Purchase approval");
  await expect(page.getByRole("dialog")).toContainText("Untitled process");
});
test("desktop concept view and narrow viewport have usable controls and no page overflow", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await ready(page);
  await page.screenshot({ path: testInfo.outputPath("desktop.png") });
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
  await page.screenshot({ path: testInfo.outputPath("mobile.png") });
});
test("validation errors are navigable and block validated export while preserving draft downloads", async ({
  page,
}) => {
  await page.goto("/");
  await ready(page);
  await page.getByRole("button", { name: "Start event", exact: true }).click();
  await ready(page, 8);
  await page.getByRole("button", { name: "Validate", exact: true }).click();
  await expect(page.locator(".issue-row").first()).toBeVisible();
  await page.locator(".issue-row").first().click();
  await expect(page.locator(".inspector .element-type")).toBeVisible();
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByRole("button", { name: /Validated BPMN/ }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Resolve the validation errors",
  );
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const event = page.waitForEvent("download");
  await page.getByRole("button", { name: /Draft BPMN/ }).click();
  expect((await event).suggestedFilename()).toContain("-draft.bpmn");
});

test("long revision chains keep their return separate from the forward arrow after edits and reload", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await ready(page);
  const review = await page.locator(".inspector .element-id").innerText();
  await page
    .getByRole("button", { name: "Add next step", exact: true })
    .click();
  // One step after the review keeps the revision run next to its
  // decision, so the run is laid out back under the review.
  await ready(page, 8);
  await page
    .locator(
      '.djs-shape[data-element-id^="UserTask_"]:not([data-element-id$="_label"])',
    )
    .filter({ hasText: "Revise request" })
    .locator(".djs-hit")
    .click();
  await page
    .getByRole("button", { name: "Add next step", exact: true })
    .click();
  await ready(page, 9);
  const assertReturn = async () => {
    const result = await page.evaluate((review) => {
      const library = JSON.parse(localStorage.getItem("bpmn-studio:v1"));
      const xml = new DOMParser().parseFromString(
        library.documents.find((d) => d.id === library.active).xml,
        "application/xml",
      );
      const shapes = [...xml.getElementsByTagNameNS("*", "BPMNShape")];
      const shape = shapes.find(
        (e) => e.getAttribute("bpmnElement") === review,
      );
      const bounds = shape.getElementsByTagNameNS("*", "Bounds")[0];
      const top = {
        x:
          Number(bounds.getAttribute("x")) +
          Number(bounds.getAttribute("width")) / 2,
        y: Number(bounds.getAttribute("y")),
      };
      const flows = [...xml.getElementsByTagNameNS("*", "sequenceFlow")].filter(
        (e) => e.getAttribute("targetRef") === review,
      );
      const points = flows
        .map((flow) =>
          [...xml.getElementsByTagNameNS("*", "BPMNEdge")].find(
            (e) => e.getAttribute("bpmnElement") === flow.id,
          ),
        )
        .map((e) =>
          [...e.getElementsByTagNameNS("*", "waypoint")].map((p) => ({
            x: Number(p.getAttribute("x")),
            y: Number(p.getAttribute("y")),
          })),
        );
      return { top, points };
    }, review);
    expect(
      result.points.some(
        (points) =>
          points.length >= 2 &&
          points.at(-1).x === result.top.x &&
          points.at(-1).y === result.top.y &&
          points[0].x === result.top.x &&
          points[0].y < result.top.y,
      ),
    ).toBe(true);
  };
  await assertReturn();
  const terminal = await page.locator(".inspector .element-id").innerText();
  const taskBox = await page
    .locator(`.djs-shape[data-element-id="${terminal}"] .djs-visual > rect`)
    .first()
    .boundingBox();
  const handle = await page
    .getByRole("button", { name: "Insert a task here" })
    .boundingBox();
  expect(
    Math.abs(handle.x + handle.width / 2 - (taskBox.x + taskBox.width / 2)),
  ).toBeLessThan(3);
  expect(
    Math.abs(handle.y + handle.height / 2 - (taskBox.y + taskBox.height)),
  ).toBeLessThan(3);
  await page.screenshot({ path: testInfo.outputPath("long-return-chain.png") });
  await page
    .getByRole("button", { name: "Add next step", exact: true })
    .click();
  await ready(page, 10);
  await assertReturn();
  await page.reload();
  await ready(page, 10);
  await assertReturn();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("imported return gateway compacts both rows and keeps a centered vertical return through reload and edits", async ({
  page,
}, testInfo) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type()))
      errors.push(message.text());
  });
  const fixture = await returnChain({ returnGateways: 1 });
  await page.setViewportSize({ width: 2200, height: 1100 });
  await page.goto("/");
  await ready(page);
  await page.locator("input[type=file]").setInputFiles({
    name: "Compacted approval.bpmn",
    mimeType: "application/xml",
    buffer: Buffer.from(await serialize(fixture.definitions)),
  });
  await ready(page, 11);
  await expect(page).toHaveTitle(/BPMN Studio/);
  await expect(page.locator("vite-error-overlay")).toHaveCount(0);
  const assertCompact = async () => {
    const result = await page.evaluate(() => {
      const library = JSON.parse(localStorage.getItem("bpmn-studio:v1"));
      const xml = new DOMParser().parseFromString(
        library.documents.find((d) => d.id === library.active).xml,
        "application/xml",
      );
      const elements = [...xml.getElementsByTagNameNS("*", "BPMNShape")];
      const shape = (name) => {
        const node = [...xml.querySelectorAll("[name]")].find(
          (e) => e.getAttribute("name") === name,
        );
        const bounds = elements
          .find((e) => e.getAttribute("bpmnElement") === node.id)
          .getElementsByTagNameNS("*", "Bounds")[0];
        return Object.fromEntries(
          ["x", "y", "width", "height"].map((key) => [
            key,
            Number(bounds.getAttribute(key)),
          ]),
        );
      };
      return Object.fromEntries(
        [
          "Review request",
          "Forward 1",
          "Forward 2",
          "Return 1",
          "Revise request",
        ].map((name) => [name, shape(name)]),
      );
    });
    const review = result["Review request"],
      first = result["Forward 1"],
      second = result["Forward 2"],
      returning = result["Return 1"],
      revise = result["Revise request"];
    // Neighbouring steps are one distance apart on both rows.
    const gap = first.x - review.x - review.width;
    expect(gap).toBeLessThanOrEqual(120);
    expect(second.x - first.x - first.width).toBe(gap);
    expect(revise.x - returning.x - returning.width).toBe(gap);
    expect(returning.x + returning.width / 2).toBe(review.x + review.width / 2);
  };
  await assertCompact();
  await page
    .locator(`.djs-shape[data-element-id="${fixture.terminal.id}"] .djs-hit`)
    .click();
  const taskBox = await page
    .locator(
      `.djs-shape[data-element-id="${fixture.terminal.id}"] .djs-visual > rect`,
    )
    .first()
    .boundingBox();
  const handle = await page
    .getByRole("button", { name: "Insert a task here" })
    .boundingBox();
  expect(
    Math.abs(handle.x + handle.width / 2 - taskBox.x - taskBox.width / 2),
  ).toBeLessThan(2);
  expect(
    Math.abs(handle.y + handle.height / 2 - taskBox.y - taskBox.height),
  ).toBeLessThan(2);
  await page.screenshot({ path: testInfo.outputPath("compacted-desktop.png") });
  await page
    .locator(".diagram-viewport")
    .screenshot({ path: testInfo.outputPath("compacted-diagram.png") });
  await page.reload();
  await ready(page, 11);
  await assertCompact();
  await page
    .locator(`.djs-shape[data-element-id="${fixture.terminal.id}"] .djs-hit`)
    .click();
  await page.getByRole("button", { name: "Insert a task here" }).click();
  await ready(page, 12);
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(errors).toEqual([]);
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
  await page.screenshot({ path: testInfo.outputPath("compacted-mobile.png") });
});

test("insertion handle scales with its task and stays centered while zooming", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  await ready(page);
  const id = await page.locator(".inspector .element-id").innerText();
  const shape = page
    .locator(`.djs-shape[data-element-id="${id}"] .djs-visual > rect`)
    .first();
  const handle = page.getByRole("button", { name: "Insert a task here" });
  const measure = async () => {
    const task = await shape.boundingBox(),
      plus = await handle.boundingBox();
    expect(
      Math.abs(plus.x + plus.width / 2 - (task.x + task.width)),
    ).toBeLessThan(2);
    expect(
      Math.abs(plus.y + plus.height / 2 - (task.y + task.height / 2)),
    ).toBeLessThan(2);
    return { width: plus.width, ratio: plus.width / task.width };
  };
  const initial = await measure();
  for (let n = 0; n < 3; n++)
    await page.getByRole("button", { name: "Zoom out", exact: true }).click();
  await expect
    .poll(async () => (await handle.boundingBox()).width)
    .toBeLessThan(initial.width * 0.6);
  const low = await measure();
  expect(Math.abs(low.ratio - initial.ratio)).toBeLessThan(0.005);
  await page.screenshot({
    path: testInfo.outputPath("scaled-plus-zoomed-out.png"),
  });
  for (let n = 0; n < 4; n++)
    await page.getByRole("button", { name: "Zoom in", exact: true }).click();
  await expect
    .poll(async () => (await handle.boundingBox()).width)
    .toBeGreaterThan(initial.width * 1.1);
  const high = await measure();
  expect(Math.abs(high.ratio - initial.ratio)).toBeLessThan(0.005);
  for (let n = 0; n < 4; n++)
    await page.getByRole("button", { name: "Zoom out", exact: true }).click();
  await handle.click();
  await ready(page, 8);
  await expect(page.getByRole("alert")).toHaveCount(0);
});
