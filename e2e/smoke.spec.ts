import { expect, test } from "@playwright/test";

test("opens the sample 2+1 plan in 3D without errors", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));

  await page.goto("/?sample=2+1");
  await expect(page.getByRole("heading", { name: "EV3D" })).toBeVisible();
  await expect(page.getByText("Örnek 2+1 Daire")).toBeVisible();
  await expect(page.locator("canvas")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(errors).toEqual([]);
});
