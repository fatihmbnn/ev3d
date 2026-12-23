import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

/** Highest point of the middle of the outer wall in the east (+x) and in the west. */
const sides = (page: Page) =>
  page.evaluate(() => {
    interface Obj {
      geometry: { getAttribute(n: string): { count: number; array: ArrayLike<number> } };
    }
    const rig = (
      window as unknown as {
        __ev3dRig: { three(): { scene: { getObjectByName(n: string): Obj | undefined } } };
      }
    ).__ev3dRig;
    const p = rig
      .three()
      .scene.getObjectByName("duvarlar")!
      .geometry.getAttribute("position").array;
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (let i = 0; i < p.length; i += 3) {
      x0 = Math.min(x0, p[i]!);
      x1 = Math.max(x1, p[i]!);
      z0 = Math.min(z0, p[i + 2]!);
      z1 = Math.max(z1, p[i + 2]!);
    }
    const top = (x: number) => {
      let y = 0;
      for (let i = 0; i < p.length; i += 3)
        if (Math.abs(p[i]! - x) < 0.01 && p[i + 2]! > z0 + 1 && p[i + 2]! < z1 - 1)
          y = Math.max(y, p[i + 1]!);
      return Math.round(y * 100) / 100;
    };
    return { east: top(x1), west: top(x0) };
  });

test("the top of an outer wall stays in one line while it moves", async ({ page }) => {
  await page.goto("/?sample=2+1-esyali");
  const view = page.locator("#wall-view");
  await expect(view).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => sides(page).catch(() => null), { timeout: 20_000 }).toBeTruthy();
  await view.selectOption("full");
  await expect.poll(() => sides(page)).toEqual({ east: 2.7, west: 2.7 });
  // Watches everything on the east side that ends at the top of the wall, lintels included.
  await page.evaluate(() => {
    const w = window as unknown as {
      __ev3dRig: {
        three(): {
          scene: {
            getObjectByName(n: string): {
              geometry: { getAttribute(n: string): { array: ArrayLike<number> } };
            };
          };
        };
      };
      __tops: { from: number; to: number }[];
    };
    const p = w.__ev3dRig
      .three()
      .scene.getObjectByName("duvarlar")
      .geometry.getAttribute("position").array;
    const of = (axis: number) => Array.from(p).filter((_, i) => i % 3 === axis);
    const east = of(0).reduce((a, b) => Math.max(a, b));
    const north = of(2).reduce((a, b) => Math.min(a, b));
    const south = of(2).reduce((a, b) => Math.max(a, b));
    // Not the corners, where the walls of the other sides end.
    const tops: number[] = [];
    for (let i = 0; i < p.length; i += 3)
      if (
        Math.abs(p[i]! - east) < 0.01 &&
        p[i + 1]! > 2.69 &&
        p[i + 2]! > north + 0.5 &&
        p[i + 2]! < south - 0.5
      )
        tops.push(i + 1);
    w.__tops = [];
    const look = () => {
      let from = Infinity;
      let to = -Infinity;
      for (const i of tops) {
        from = Math.min(from, p[i]!);
        to = Math.max(to, p[i]!);
      }
      w.__tops.push({ from, to });
      requestAnimationFrame(look);
    };
    look();
  });
  for (const [option, height] of [
    ["front", 0.9],
    ["full", 2.7],
  ] as const) {
    await view.selectOption(option);
    await expect.poll(async () => (await sides(page)).east).toBe(height);
  }
  const moving = await page.evaluate(() =>
    (window as unknown as { __tops: { from: number; to: number }[] }).__tops.filter(
      (t) => t.to < 2.69 && t.to > 0.91,
    ),
  );
  expect(moving.length).toBeGreaterThan(3);
  expect(Math.max(...moving.map((t) => t.to - t.from))).toBeLessThan(0.01);
});

test("walls in front of the camera go down and come back", async ({ page }) => {
  await page.goto("/?sample=2+1-esyali");
  const view = page.locator("#wall-view");
  await expect(view).toBeVisible({ timeout: 20_000 });
  await page.waitForFunction(() => {
    const rig = (
      window as unknown as {
        __ev3dRig?: { three(): { scene: { getObjectByName(n: string): unknown } } };
      }
    ).__ev3dRig;
    return !!rig?.three().scene.getObjectByName("duvarlar");
  });
  // The maket opens from the north-east.
  await expect.poll(() => sides(page), { timeout: 15_000 }).toEqual({ east: 0.9, west: 2.7 });
  await view.selectOption("full");
  await expect.poll(() => sides(page)).toEqual({ east: 2.7, west: 2.7 });
  await view.selectOption("low");
  await expect.poll(() => sides(page)).toEqual({ east: 0.9, west: 0.9 });

  // The exported file has the whole house, and the maket stays as it was.
  await page.getByTestId("export-menu").click();
  const download = page.waitForEvent("download", { timeout: 60_000 });
  await page.getByTestId("export-glb").click();
  const glb = readFileSync(await (await download).path());
  const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString("utf8")) as {
    nodes: { name?: string; mesh?: number }[];
    meshes: { primitives: { attributes: { POSITION: number } }[] }[];
    accessors: { max: number[] }[];
  };
  const walls = json.meshes[json.nodes.find((n) => n.name === "duvarlar")!.mesh!]!;
  const top = Math.max(
    ...walls.primitives.map((p) => json.accessors[p.attributes.POSITION]!.max[1]!),
  );
  expect(top).toBeCloseTo(2.7, 2);
  await expect.poll(() => sides(page)).toEqual({ east: 0.9, west: 0.9 });

  // Walking inside: every wall is whole.
  await page.getByRole("button", { name: "Gez", exact: true }).click();
  await expect.poll(() => sides(page), { timeout: 15_000 }).toEqual({ east: 2.7, west: 2.7 });
});
