import { expect, test } from "@playwright/test";

test("home page renders an empty 3D scene", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "EV3D" })).toBeVisible();
  await expect(page.locator("canvas")).toBeVisible();
});
