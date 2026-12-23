import { expect, test, type Page } from "@playwright/test";

/** Names of the floor and wall materials of the house as drawn right now. */
const finishes = (page: Page) =>
  page.evaluate(() => {
    interface Obj {
      material?: { name: string } | { name: string }[];
    }
    const rig = (
      window as unknown as {
        __ev3dRig: { three(): { scene: { traverse(fn: (o: Obj) => void): void } } };
      }
    ).__ev3dRig;
    const names = new Set<string>();
    rig.three().scene.traverse((o) => {
      for (const m of [o.material ?? []].flat())
        if (/^(floor|wall):/.test(m.name)) names.add(m.name);
    });
    return [...names].sort();
  });
const sofa = (page: Page) =>
  page.evaluate(
    () =>
      (
        window as unknown as {
          __ev3dFurniture: {
            getState(): {
              history: {
                present: { catalogId: string; materialOverrides: Record<string, string> }[];
              };
            };
          };
        }
      ).__ev3dFurniture
        .getState()
        .history.present.find((f) => f.catalogId.startsWith("sofa"))?.materialOverrides,
  );

test("a decor style changes floors, walls and furniture in one undoable step", async ({ page }) => {
  await page.goto("/?sample=2+1-esyali");
  await expect(page.getByTestId("play-tour")).toBeVisible({ timeout: 20_000 });
  await page.waitForFunction(() => "__ev3dFurniture" in window && "__ev3dRig" in window);
  const before = await finishes(page);
  const own = await sofa(page);

  await page.getByTestId("decor-menu").click();
  await page.getByTestId("decor-koyu-modern").click();
  await expect(page.getByTestId("decor-koyu-modern")).toHaveAttribute("aria-checked", "true");
  await expect.poll(() => finishes(page)).toContain("floor:parquet_walnut");
  expect(await finishes(page)).toContain("wall:paint_grey");
  expect(Object.values((await sofa(page))!)).toEqual(["kumas_lacivert"]);

  await page.mouse.click(120, 560);
  await expect(page.getByTestId("decor-koyu-modern")).toBeHidden();
  await page.keyboard.press("Control+z");
  await expect.poll(() => finishes(page)).toEqual(before);
  expect(await sofa(page)).toEqual(own);
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(() => finishes(page)).toContain("floor:parquet_walnut");
});
