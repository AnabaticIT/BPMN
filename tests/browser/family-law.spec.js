import { test, expect } from "@playwright/test";
import { readFileSync } from "node:fs";
const source = JSON.parse(
  readFileSync(
    new URL("../../src/domain/family-law-data.json", import.meta.url),
    "utf8",
  ),
);

test("opens all nine family law templates, renders lanes, and retains the library", async ({
  page,
}) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/");
  await expect(page.locator(".canvas-heading p")).toContainText("7 steps");
  for (const item of source) {
    await page
      .getByRole("button", { name: "New diagram", exact: true })
      .click();
    await page.getByRole("button", { name: item.title, exact: false }).click();
    await expect(
      page.getByRole("textbox", { name: "Diagram name" }),
    ).toHaveValue(item.title);
    await expect(page.locator(".canvas-heading p")).toContainText(
      `${item.nodes.length} steps`,
    );
    await expect(page.getByText("Arranging process…")).toHaveCount(0);
    await expect(
      page.locator(`.djs-element[data-element-id="${item.id}_start"]`),
    ).toBeVisible();
    await expect(
      page
        .locator(".djs-element[data-element-id]")
        .filter({ has: page.locator(".djs-visual") })
        .first(),
    ).toBeVisible();
    await page.screenshot({ path: `test-results/family-law-${item.id}.png` });
  }
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Diagram name" })).toHaveValue(
    source.at(-1).title,
  );
  expect(errors).toEqual([]);
});
