import { expect, test, type Page } from "@playwright/test";

interface Item {
  id: string;
  catalogId: string;
  position: { x: number; y: number; z: number };
  rotationY: number;
  materialOverrides: Record<string, string>;
  locked?: boolean;
}

// Dev hooks: window.__ev3dFurniture (zustand store) and window.__ev3dRig (camera, R3F state).
const items = (page: Page) =>
  page.evaluate(() => {
    const store = (
      window as unknown as Record<string, { getState: () => { history: { present: unknown } } }>
    ).__ev3dFurniture!;
    return store.getState().history.present;
  }) as Promise<Item[]>;

const selected = (page: Page) =>
  page.evaluate(() => {
    const store = (
      window as unknown as Record<string, { getState: () => { selectedId: string | null } }>
    ).__ev3dFurniture!;
    return store.getState().selectedId;
  });

/** Client coordinates of a world point. */
const screenOf = (page: Page, x: number, y: number, z: number) =>
  page.evaluate(
    ([x, y, z]) => {
      const rig = (
        window as unknown as Record<
          string,
          { camera: { position: unknown } & Record<string, unknown> }
        >
      ).__ev3dRig!;
      const cam = rig.camera as unknown as {
        updateMatrixWorld: () => void;
        matrixWorldInverse: { elements: number[] };
        projectionMatrix: { elements: number[] };
      };
      cam.updateMatrixWorld();
      const mul = (m: number[], v: number[]) =>
        [0, 1, 2, 3].map(
          (r) => m[r]! * v[0]! + m[4 + r]! * v[1]! + m[8 + r]! * v[2]! + m[12 + r]! * v[3]!,
        );
      const view = mul(cam.matrixWorldInverse.elements, [x!, y!, z!, 1]);
      const clip = mul(cam.projectionMatrix.elements, view);
      const nx = clip[0]! / clip[3]!;
      const ny = clip[1]! / clip[3]!;
      const r = document.querySelector("canvas")!.getBoundingClientRect();
      return { x: r.left + ((nx + 1) / 2) * r.width, y: r.top + ((1 - ny) / 2) * r.height };
    },
    [x, y, z],
  );

/** Top-down view (kuşbakışı) keeps screen ↔ floor mapping simple and stable. */
async function openTopView(page: Page) {
  await page.goto("/?sample=2+1&cam=kusbakisi&time=13");
  await expect(page.locator("canvas")).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(() => !!(window as unknown as Record<string, unknown>).__ev3dFurniture),
    )
    .toBe(true);
  await waitCameraStill(page);
}

/** Waits until the camera has stopped moving (mode transitions are animated). */
async function waitCameraStill(page: Page) {
  const pose = () =>
    page.evaluate(() => {
      const rig = (
        window as unknown as Record<
          string,
          { camera: { position: { x: number; y: number; z: number } } } | undefined
        >
      ).__ev3dRig;
      const p = rig?.camera.position;
      return p ? `${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)}` : "";
    });
  let last = "";
  await expect
    .poll(
      async () => {
        const now = await pose();
        const still = now !== "" && now === last;
        last = now;
        return still;
      },
      { timeout: 15_000, intervals: [400] },
    )
    .toBe(true);
}

/** Waits until the model of a furniture item is in the scene. */
async function waitModel(page: Page, id: string) {
  await expect
    .poll(() =>
      page.evaluate((id) => {
        interface Node {
          isMesh?: boolean;
          userData: { furnitureId?: string };
          children: Node[];
        }
        const w = window as unknown as Record<string, { three: () => { scene: Node } } | undefined>;
        const holds = (o: Node, inside: boolean): boolean => {
          const here = inside || o.userData.furnitureId === id;
          return (here && !!o.isMesh) || o.children.some((c) => holds(c, here));
        };
        const scene = w.__ev3dRig?.three().scene;
        return !!scene && holds(scene, false);
      }, id),
    )
    .toBe(true);
}

async function dragWorld(page: Page, from: [number, number], to: [number, number], y = 0.4) {
  const a = await screenOf(page, from[0], y, from[1]);
  const b = await screenOf(page, to[0], y, to[1]);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++)
    await page.mouse.move(a.x + ((b.x - a.x) * i) / 10, a.y + ((b.y - a.y) * i) / 10);
  await page.mouse.up();
}

test("catalog, drag, wall snap, collision revert and undo for every operation", async ({
  page,
}) => {
  await openTopView(page);
  await page.getByTestId("toggle-catalog").click();
  await expect(page.getByTestId("catalog-panel")).toBeVisible();

  // Search filters the catalog.
  await page.getByLabel("Katalogda ara").fill("kanepe");
  await expect(page.getByTestId("catalog-item-sofa_01")).toBeVisible();
  await expect(page.getByTestId("catalog-item-fridge")).toHaveCount(0);
  await page.getByLabel("Katalogda ara").fill("");

  // 1. Click → added at the view centre, selected, panel open.
  await page.getByTestId("catalog-item-sofa_01").click();
  await expect.poll(async () => (await items(page)).length).toBe(1);
  await expect(page.getByTestId("furniture-name")).toHaveText("Üçlü Kanepe");
  const added = (await items(page))[0]!;
  // Its model loads after it has been added: only then there is something to grab.
  await waitModel(page, added.id);

  // 2. Drag inside the salon, near the west wall: snaps back-to-wall, parallel.
  await dragWorld(page, [added.position.x, added.position.z], [0.9, 7.0]);
  await expect
    .poll(async () => (await items(page))[0]!.position.x, { timeout: 5000 })
    .toBeLessThan(1);
  let sofa = (await items(page))[0]!;
  expect(sofa.position.x).toBeCloseTo(0.125 + 0.33, 1);
  expect(sofa.rotationY).toBeCloseTo(Math.PI / 2, 2);
  // Distance helpers to the nearest walls (the one in front is more than 4 m away here).
  await expect(page.locator('[data-testid^="distance-"]').first()).toBeVisible();

  // 3. Dropped across a wall (into the kitchen wall at x = 6.5): reverts to where it was.
  await dragWorld(page, [sofa.position.x, sofa.position.z], [6.5, 7.0]);
  await page.waitForTimeout(300);
  expect((await items(page))[0]!.position).toEqual(sofa.position);

  // 4. R: +90°.  5. Material.  6. Ctrl+D duplicate.  7. Lock.  8. Locked: Del is ignored.
  await page.keyboard.press("r");
  await expect.poll(async () => (await items(page))[0]!.rotationY).toBeCloseTo(Math.PI, 2);
  await page.getByTestId("material-ana-kumas_lacivert").click();
  await expect
    .poll(async () => (await items(page))[0]!.materialOverrides.ana)
    .toBe("kumas_lacivert");
  await page.keyboard.press("Control+d");
  await expect.poll(async () => (await items(page)).length).toBe(2);
  const copyId = await selected(page);
  await page.getByTestId("furniture-lock").click();
  await expect
    .poll(async () => (await items(page)).find((f) => f.id === copyId)!.locked)
    .toBe(true);
  await page.keyboard.press("Delete");
  await page.waitForTimeout(200);
  expect(await items(page)).toHaveLength(2);
  // 9. Unlock and delete.
  await page.getByTestId("furniture-lock").click();
  await page.keyboard.press("Delete");
  await expect.poll(async () => (await items(page)).length).toBe(1);

  // Undo everything, step by step: delete, unlock, lock, duplicate, material, rotate, move, add.
  const expectations: Array<(list: Item[]) => boolean> = [
    (l) => l.length === 2 && !l[1]!.locked,
    (l) => l.length === 2 && l[1]!.locked === true,
    (l) => l.length === 2 && !l[1]!.locked,
    (l) => l.length === 1 && l[0]!.materialOverrides.ana === "kumas_lacivert",
    (l) => l.length === 1 && !l[0]!.materialOverrides.ana,
    (l) => Math.abs(l[0]!.rotationY - Math.PI / 2) < 1e-6,
    (l) => l[0]!.position.x === added.position.x && l[0]!.position.z === added.position.z,
    (l) => l.length === 0,
  ];
  await page.mouse.click(5, 5); // focus the page, not an input
  for (const ok of expectations) {
    await page.keyboard.press("Control+z");
    await expect.poll(async () => ok(await items(page))).toBe(true);
  }
  // And redo brings the sofa back.
  await page.keyboard.press("Control+Shift+z");
  await expect.poll(async () => (await items(page)).length).toBe(1);
  sofa = (await items(page))[0]!;
  expect(sofa.catalogId).toBe("sofa_01");
});

test("drag and drop from the catalog onto the floor", async ({ page }) => {
  await openTopView(page);
  await page.getByTestId("toggle-catalog").click();
  const target = await screenOf(page, 8.0, 0, 7.0); // kitchen
  const canvas = page.locator("canvas");
  const box = (await canvas.boundingBox())!;
  await page
    .getByTestId("catalog-item-round_table")
    .dragTo(canvas, { targetPosition: { x: target.x - box.x, y: target.y - box.y } });
  await expect.poll(async () => (await items(page)).length).toBe(1);
  const t = (await items(page))[0]!;
  expect(t.catalogId).toBe("round_table");
  expect(Math.abs(t.position.x - 8.0)).toBeLessThan(0.6);
  expect(Math.abs(t.position.z - 7.0)).toBeLessThan(0.6);
});

test("QA mode does not follow the user to other screens", async ({ page }) => {
  // A screenshot URL (?qa=1) hides the catalog; after moving to the editor and back to 3D the
  // catalog must be there again and adding from it must work.
  await page.goto("/?sample=2+1&cam=salon&qa=1&time=13");
  await expect(page.getByTestId("toggle-catalog")).toHaveCount(0);
  await page.getByRole("button", { name: "2D'de düzenle" }).click();
  await expect(page).not.toHaveURL(/qa=1/);
  await page.getByRole("button", { name: "3D'ye Geç" }).click();
  await expect(page).toHaveURL(/view=draft/);
  await page.getByTestId("toggle-catalog").click();
  await page.getByTestId("catalog-item-armchair_01").click();
  await expect
    .poll(async () => (await items(page)).map((f) => f.catalogId))
    .toEqual(["armchair_01"]);
});

test("50-item scene: 60 FPS at medium quality and under 150 draw calls", async ({ page }) => {
  test.slow();
  await page.goto("/?sample=2+1-esyali&stats=1&quality=medium&time=13");
  await expect.poll(async () => (await items(page)).length, { timeout: 20_000 }).toBe(50);
  // Wait until every model is in the scene graph.
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          const rig = (
            window as unknown as Record<
              string,
              | {
                  three: () => {
                    scene: { getObjectByName: (n: string) => { children: unknown[] } | undefined };
                  };
                }
              | undefined
            >
          ).__ev3dRig;
          const g = rig?.three().scene.getObjectByName("furniture");
          let meshes = 0;
          const walk = (o: { children: unknown[]; isMesh?: boolean }) => {
            if (o.isMesh) meshes++;
            o.children.forEach((c) => walk(c as typeof o));
          };
          if (g) walk(g);
          return meshes;
        }),
      { timeout: 30_000 },
    )
    .toBeGreaterThan(30);
  await page.waitForTimeout(11_000);
  const report = await page.evaluate(async () => {
    const w = window as unknown as Record<string, () => unknown> & {
      __ev3dRig: {
        three: () => {
          gl: {
            info: {
              autoReset: boolean;
              reset: () => void;
              render: { calls: number; triangles: number };
            };
          };
        };
      };
    };
    const info = w.__ev3dRig.three().gl.info;
    info.autoReset = false;
    info.reset();
    let frames = 0;
    await new Promise<void>((done) => {
      const tick = () => (++frames >= 60 ? done() : requestAnimationFrame(tick));
      requestAnimationFrame(tick);
    });
    const calls = info.render.calls / frames;
    const triangles = info.render.triangles / frames;
    info.autoReset = true;
    const stats = w.__ev3dStats!() as { fps: number; avg10s: number | null };
    return { calls, triangles, fps: stats.fps, avg: stats.avg10s };
  });
  console.log(
    `50 eşya: ${report.avg?.toFixed(1)} FPS (10 sn), ${report.calls.toFixed(0)} draw call/kare, ${Math.round(report.triangles / 1000)}k üçgen/kare`,
  );
  expect(report.avg).toBeGreaterThanOrEqual(58);
  expect(report.calls).toBeLessThan(150);
});
