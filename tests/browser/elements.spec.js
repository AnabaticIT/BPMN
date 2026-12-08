import { test, expect } from "@playwright/test";

const ready = async (page) => {
  // The loader is absent before the app mounts, so first wait for the
  // workspace the app stores once the diagram has loaded.
  await page.waitForFunction(() => localStorage.getItem("bpmn-studio:v1"));
  await expect(page.getByText("Arranging process…")).toHaveCount(0, {
    timeout: 20000,
  });
  await expect(page.getByRole("alert")).toHaveCount(0);
};
const select = async (page, name) => {
  const id = await page.evaluate((name) => {
    const data = JSON.parse(localStorage.getItem("bpmn-studio:v1"));
    const xml = new DOMParser().parseFromString(
      data.documents.find((d) => d.id === data.active).xml,
      "application/xml",
    );
    return [...xml.querySelectorAll("[name]")].find(
      (e) => e.getAttribute("name") === name,
    )?.id;
  }, name);
  await page.locator(`.djs-element[data-element-id="${id}"]`).first().click();
  await expect(
    page.getByRole("textbox", { name: "Name", exact: true }),
  ).toHaveValue(name);
  return id;
};

test("adds every palette element and renders it without errors", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto("/");
  await ready(page);
  const add = async (label) => {
    await page.getByRole("button", { name: label, exact: true }).click();
    await ready(page);
  };
  for (const [step, label] of [
    ["Submit request", "Call activity"],
    ["Submit request", "Transaction"],
    ["Review request", "Event subprocess"],
    ["Review request", "Data store"],
    ["Review request", "Data object"],
    ["Issue purchase order", "Group"],
    ["Issue purchase order", "Boundary event"],
  ]) {
    await select(page, step);
    await add(label);
  }
  const rendered = await page.evaluate(() =>
    [...document.querySelectorAll(".djs-element")].map((e) =>
      e.getAttribute("data-element-id"),
    ),
  );
  for (const prefix of [
    "CallActivity",
    "Transaction",
    "SubProcess",
    "DataStoreReference",
    "DataObjectReference",
    "Group",
    "DataOutputAssociation",
  ])
    expect(rendered.some((id) => id.startsWith(prefix))).toBe(true);
  // The new boundary event becomes a compensation event with its handler.
  await page
    .getByRole("combobox", { name: "Event definition" })
    .selectOption("Compensate");
  await ready(page);
  await expect(
    page.locator(".djs-element[data-element-id^='Association']"),
  ).not.toHaveCount(0);
  await expect(page.locator(".validation-summary")).toContainText(
    "No structural errors",
  );
  await page.getByRole("button", { name: "Fit diagram", exact: true }).click();
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT });
  expect(errors).toEqual([]);
});
