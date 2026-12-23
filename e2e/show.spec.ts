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

const eye = (page: Page) =>
  page.evaluate(() => {
    const rig = (
      window as unknown as {
        __ev3dRig: { camera: { position: { x: number; y: number; z: number } } };
      }
    ).__ev3dRig;
    const { x, y, z } = rig.camera.position;
    return { x, y, z };
  });

test("the tour walks through the rooms and can be left", async ({ page }) => {
  await page.goto("/?sample=2+1-esyali");
  await expect(page.getByTestId("play-tour")).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1500);
  await page.getByTestId("play-tour").click();
  await expect(bar(page)).toHaveAttribute("data-show", "tour");
  await expect(page.getByTestId("toggle-catalog")).toBeHidden();
  // The front door is in the east wall of the hall (z = 3.6 … 5).
  await expect.poll(async () => (await eye(page)).y, { timeout: 15_000 }).toBeLessThan(1.8);
  // First stop: the bedroom north of it.
  await expect(bar(page)).toContainText("Yatak Odası 2", { timeout: 15_000 });
  expect((await eye(page)).z).toBeLessThan(3.6);

  // The last frames are in the living room.
  await seek(page, 50);
  await expect.poll(async () => (await eye(page)).x).toBeLessThan(6.5);
  await expect.poll(async () => (await eye(page)).z).toBeGreaterThan(5);
  await seek(page, null);

  await page.keyboard.press("Escape");
  await expect(bar(page)).toHaveAttribute("data-show", "none");
  await expect(page.getByTestId("toggle-catalog")).toBeVisible();
  await expect.poll(async () => (await eye(page)).y, { timeout: 15_000 }).toBeGreaterThan(5);
});

test("the build-up is downloaded as a video; giving up keeps no file", async ({ page }) => {
  await page.goto("/?sample=2+1-esyali");
  await expect(page.getByTestId("export-menu")).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1500);
  let files = 0;
  page.on("download", () => files++);

  await page.getByTestId("export-menu").click();
  await page.getByTestId("export-tour").click();
  await expect(page.getByTestId("recording")).toBeVisible();
  await page.waitForTimeout(1500);
  await page.getByTestId("skip-show").click();
  await expect(bar(page)).toHaveAttribute("data-show", "none");
  await expect(page.getByTestId("recording")).toBeHidden();
  expect(files).toBe(0);

  await page.getByTestId("export-menu").click();
  const download = page.waitForEvent("download", { timeout: 60_000 });
  await page.getByTestId("export-buildup").click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/kurulum\.(mp4|webm)$/);
  const { statSync } = await import("node:fs");
  expect(statSync(await file.path()).size).toBeGreaterThan(200_000);
});
