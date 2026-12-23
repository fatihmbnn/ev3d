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
