import { NodeIO } from "@gltf-transform/core";
import { ALL_EXTENSIONS } from "@gltf-transform/extensions";
import { expect, test, type Download, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";

type Vec3 = [number, number, number];
interface Item {
  id: string;
  catalogId: string;
  position: { x: number; y: number; z: number };
}

/** Dev hooks the app puts on `window` (see App.tsx, CameraRig.tsx, photoStore.ts). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Hooks = Record<string, any>;

const furniture = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as {
      __ev3dFurniture: { getState: () => { history: { present: Item[] } } };
    };
    return w.__ev3dFurniture.getState().history.present;
  });

const cameraPosition = (page: Page) =>
  page.evaluate(() => {
    const w = window as unknown as { __ev3dRig: { camera: { position: { toArray: () => Vec3 } } } };
    return w.__ev3dRig.camera.position.toArray();
  });

/** Opens the furnished sample and saves it as a project ("Kaydet"). */
async function savedProject(page: Page) {
  await page.goto("/?sample=2+1-esyali");
  await expect(page.getByTestId("save-project")).toBeVisible();
  await expect.poll(async () => (await furniture(page)).length).toBe(50);
  await page.getByTestId("save-project").click();
  await expect(page).toHaveURL(/view=draft&p=p[0-9a-z]+/);
  return new URL(page.url()).searchParams.get("p")!;
}

const pngSize = (bytes: Buffer) => ({ w: bytes.readUInt32BE(16), h: bytes.readUInt32BE(20) });
const downloaded = async (d: Download) => readFileSync((await d.path())!);

test("reopens the project where it was left after a reload", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const id = await savedProject(page);
  await expect(page.getByText("Örnek 2+1 (eşyalı) (kopya)")).toBeVisible();

  // Move the sofa, turn the camera and set the evening; all are saved within 2 s.
  await page.waitForFunction(() => (window as unknown as Hooks).__ev3dRig?.controls());
  const sofa = (await furniture(page)).find((f) => f.catalogId === "sofa_03")!;
  await page.evaluate(
    async ([id, x]) => {
      const w = window as unknown as Hooks;
      const item = w.__ev3dFurniture.getState().history.present.find((f: Item) => f.id === id);
      w.__ev3dFurniture.getState().update(id, { position: { ...item.position, x } });
      const rig = w.__ev3dRig;
      await rig.controls().setLookAt(14, 6, 2, 5, 0, 5, false);
      rig.store.getState().setTimeOfDay(18.5);
    },
    [sofa.id, sofa.position.x - 0.5] as const,
  );
  await page.waitForTimeout(100);
  await page.evaluate(() =>
    (window as unknown as Hooks).__ev3dRig.controls().dispatchEvent({ type: "rest" }),
  );
  // Written about 2 s after the last change (debounce).
  await expect(page.getByTestId("save-status")).toHaveAttribute("data-state", "saved", {
    timeout: 6_000,
  });

  // A plain reload of the project URL (no time parameter): everything comes back.
  await page.goto(`/?view=draft&p=${id}`);
  await expect.poll(async () => (await furniture(page)).length).toBe(50);
  await page.waitForFunction(() => (window as unknown as Hooks).__ev3dRig?.controls());
  await page.waitForTimeout(500);
  const moved = (await furniture(page)).find((f) => f.id === sofa.id)!;
  expect(moved.position.x).toBeCloseTo(sofa.position.x - 0.5, 3);
  const cam = await cameraPosition(page);
  expect(cam[0]).toBeCloseTo(14, 1);
  expect(cam[1]).toBeCloseTo(6, 1);
  expect(cam[2]).toBeCloseTo(2, 1);
  await expect(page.getByText("18:30")).toBeVisible();

  // The home page offers to continue it.
  await page.goto("/");
  await expect(page.getByTestId("continue-project")).toContainText("(kopya)");
  await page.getByTestId("continue-project").click();
  await expect(page).toHaveURL(new RegExp(`p=${id}`));
  expect(errors).toEqual([]);
});

test("keeps an editor plan across a reload", async ({ page }) => {
  await page.goto("/?edit=sample");
  // "sample" makes a project and the URL points at it, so a reload does not start over.
  await expect(page).toHaveURL(/edit=?&p=p[0-9a-z]+/);
  const title = (await page.getByText(/2D düzeltme · /).textContent())!;
  const url = page.url();
  await page.reload();
  await expect(page).toHaveURL(url);
  await expect(page.getByText(title)).toBeVisible();
});

test("Projelerim lists, renames, duplicates and deletes projects", async ({ page }) => {
  await savedProject(page);
  // Wait for the 3D thumbnail (written a few seconds after opening).
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const list = await (window as unknown as Hooks).__ev3dProjects.repo.list();
          return String(list[0]?.thumbnail ?? "").slice(0, 15);
        }),
      { timeout: 15_000 },
    )
    .toBe("data:image/webp");

  await page.goto("/?projects");
  const cards = page.getByTestId("project-card");
  await expect(cards).toHaveCount(1);
  await expect(cards.first().locator("img")).toHaveAttribute("src", /^data:image\/webp/);
  await expect(cards.first()).toContainText("50 eşya");

  await cards.first().getByRole("button", { name: "Adlandır" }).click();
  await page.getByLabel("Proje adı").fill("Kadıköy daire");
  await page.getByRole("button", { name: "Tamam" }).click();
  await expect(cards.first()).toContainText("Kadıköy daire");

  await cards.first().getByRole("button", { name: "Kopyala" }).click();
  await expect(cards).toHaveCount(2);
  await expect(page.getByText("Kadıköy daire (kopya)")).toBeVisible();

  await cards.first().getByTestId("project-delete").click();
  await page.getByTestId("confirm-delete").click();
  await expect(cards).toHaveCount(1);

  await cards.first().getByRole("button", { name: "3D" }).click();
  await expect(page).toHaveURL(/view=draft&p=/);
  await expect.poll(async () => (await furniture(page)).length).toBe(50);
});

test("exports .ev3d.json, GLB and a 2× screenshot; the project file opens again", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 1200, height: 800 });
  await savedProject(page);
  await page.waitForTimeout(1500);

  // .ev3d.json
  await page.getByTestId("export-menu").click();
  const [projectFile] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("export-project").click(),
  ]);
  expect(projectFile.suggestedFilename()).toBe("ornek-21-esyali-kopya.ev3d.json");
  const json = JSON.parse((await downloaded(projectFile)).toString("utf8"));
  expect(json).toMatchObject({ format: "ev3d", version: 1 });
  expect(json.plan.floors[0].furniture).toHaveLength(50);
  expect(json.catalog.map((c: { id: string }) => c.id)).toContain("sofa_03");
  expect(json.catalog.find((c: { id: string }) => c.id === "sofa_03").license).toBeTruthy();
  expect(json.view.mode).toBe("orbit");

  // GLB: the house and all 50 items, with textures, readable by glTF tools.
  await page.getByTestId("export-menu").click();
  const [glbFile] = await Promise.all([
    page.waitForEvent("download", { timeout: 60_000 }),
    page.getByTestId("export-glb").click(),
  ]);
  expect(glbFile.suggestedFilename()).toBe("ornek-21-esyali-kopya.glb");
  const doc = await new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .readBinary(new Uint8Array(await downloaded(glbFile)));
  const root = doc.getRoot();
  const nodes = root.listNodes().filter((n) => n.getMesh());
  expect(nodes.length).toBeGreaterThan(50);
  expect(root.listTextures().length).toBeGreaterThan(5);
  // Bounds of the house in metres (the sample is 11 × 9 m, 2.7 m high).
  let min = [Infinity, Infinity, Infinity];
  let max = [-Infinity, -Infinity, -Infinity];
  for (const n of nodes) {
    const t = n.getTranslation();
    min = min.map((v, i) => Math.min(v, t[i]!));
    max = max.map((v, i) => Math.max(v, t[i]!));
  }
  expect(max[0]! - min[0]!).toBeLessThan(12);
  expect(max[2]! - min[2]!).toBeLessThan(10);

  // Screenshot at twice the canvas' CSS size.
  const canvas = await page.locator("canvas").first().boundingBox();
  await page.getByTestId("export-menu").click();
  const [shot] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("export-png").click(),
  ]);
  const size = pngSize(await downloaded(shot));
  expect(size.w).toBe(Math.round(canvas!.width * 2));
  expect(size.h).toBe(Math.round(canvas!.height * 2));

  // The project file opens as a new project with the same furniture.
  await page.goto("/?projects");
  await page.getByTestId("project-file-input").setInputFiles({
    name: "ev.ev3d.json",
    mimeType: "application/json",
    buffer: await downloaded(projectFile),
  });
  await expect(page).toHaveURL(/view=draft&p=/);
  await expect.poll(async () => (await furniture(page)).length).toBe(50);
  await page.goto("/?projects");
  await expect(page.getByTestId("project-card")).toHaveCount(2);

  // Other files are refused with a message.
  await page.getByTestId("project-file-input").setInputFiles({
    name: "bozuk.ev3d.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"format":"baska"}'),
  });
  await expect(page.getByRole("alert")).toContainText(".ev3d.json");
});

test("photo mode renders 500 samples into a noise-free PNG", async ({ page }) => {
  // The first compile of the path tracing shader takes 1–2 minutes on ANGLE/D3D.
  test.setTimeout(420_000);
  await page.setViewportSize({ width: 960, height: 640 });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/?sample=2+1-esyali&time=13");
  await expect.poll(async () => (await furniture(page)).length).toBe(50);
  await page.waitForTimeout(2000);
  // Keep the image at 250 samples: the difference to 500 measures the remaining noise.
  await page.evaluate(() =>
    (window as unknown as Hooks).__ev3dPhoto.setState({ snapshotAt: [250] }),
  );
  await page.getByTestId("open-photo").click();
  const panel = page.getByTestId("photo-panel");
  await expect(panel).toBeVisible();
  // The rest of the UI makes way and the camera is frozen.
  await expect(page.getByTestId("export-menu")).toHaveCount(0);
  await expect(panel).toHaveAttribute("data-status", "done", { timeout: 400_000 });
  await expect(panel).toContainText("500 / 500 örnek");

  const noise = await page.evaluate(async () => {
    const s = (window as unknown as Hooks).__ev3dPhoto.getState();
    const pixels = async (b: Blob) => {
      const bm = await createImageBitmap(b);
      const c = new OffscreenCanvas(bm.width, bm.height);
      const g = c.getContext("2d")!;
      g.drawImage(bm, 0, 0);
      return g.getImageData(0, 0, bm.width, bm.height).data;
    };
    const a = await pixels(s.result);
    const b = await pixels(s.snapshots[250]);
    let sum = 0;
    for (let i = 0; i < a.length; i += 4) {
      const d =
        (Math.abs(a[i]! - b[i]!) +
          Math.abs(a[i + 1]! - b[i + 1]!) +
          Math.abs(a[i + 2]! - b[i + 2]!)) /
        3;
      sum += d * d;
    }
    // Image 500 = (image 250 + 250 independent samples) / 2, so their difference has the
    // standard deviation of the 500-sample image's noise.
    return Math.sqrt(sum / (a.length / 4));
  });
  console.log(`photo noise (RMS, 8-bit): ${noise.toFixed(2)}`);
  expect(noise).toBeLessThan(2.5);

  const [png] = await Promise.all([
    page.waitForEvent("download"),
    page.getByTestId("photo-download").click(),
  ]);
  expect(png.suggestedFilename()).toBe("ornek-21-esyali-foto.png");
  const bytes = await downloaded(png);
  expect(bytes.subarray(1, 4).toString()).toBe("PNG");
  const canvas = await page.locator("canvas").first().boundingBox();
  expect(pngSize(bytes).w).toBeGreaterThanOrEqual(Math.round(canvas!.width));

  await page.getByTestId("photo-close").click();
  await expect(page.getByTestId("export-menu")).toBeVisible();
  expect(errors).toEqual([]);
});
