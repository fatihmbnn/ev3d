import { expect, test, type Page } from "@playwright/test";

const bar = (page: Page) => page.getByTestId("show-bar");
/** Highest point of the walls right now. */
const wallTop = (page: Page) =>
  page.evaluate(() => {
    const rig = (window as unknown as { __ev3dRig?: { three: () => { scene: unknown } } })
      .__ev3dRig;
    if (!rig) return -99;
    const scene = rig.three().scene as {
      getObjectByName: (n: string) => {
        geometry: { attributes: { position: { array: number[] } } };
      };
    };
    const p = scene.getObjectByName("duvarlar").geometry.attributes.position.array;
    let top = -1;
    for (let i = 1; i < p.length; i += 3) top = Math.max(top, p[i]!);
    return top;
  });
const seek = (page: Page, t: number | null) =>
  page.evaluate((t) => {
    const w = window as unknown as { __ev3dSeek?: number };
    if (t === null) delete w.__ev3dSeek;
    else w.__ev3dSeek = t;
  }, t);

test("the house builds itself from the drawing and can be skipped", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?sample=2+1-esyali");
  await expect(page.getByTestId("play-buildup")).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => wallTop(page), { timeout: 15_000 }).toBeCloseTo(2.7, 1);

  await seek(page, 0.3);
  await page.getByTestId("play-buildup").click();
  await expect(bar(page)).toHaveAttribute("data-show", "buildup");
  await expect(page.getByTestId("toggle-catalog")).toBeHidden();
  // Only the drawing at first, then the walls come up.
  await expect.poll(() => wallTop(page), { timeout: 15_000 }).toBeLessThan(0);
  await seek(page, 3);
  await expect.poll(() => wallTop(page)).toBeGreaterThan(1);

  await page.getByTestId("skip-show").click();
  await expect(bar(page)).toHaveAttribute("data-show", "none");
  await expect.poll(() => wallTop(page)).toBeCloseTo(2.7, 3);
  await expect(page.getByTestId("toggle-catalog")).toBeVisible();

  // Left alone it ends by itself.
  await seek(page, null);
  await page.getByTestId("play-buildup").click();
  await expect(bar(page)).toHaveAttribute("data-show", "buildup");
  await expect(bar(page)).toHaveAttribute("data-show", "none", { timeout: 40_000 });
  expect(errors).toEqual([]);
});
