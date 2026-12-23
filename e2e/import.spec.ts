import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

/**
 * Faz 5 acceptance: a plan image is analysed entirely in the browser (no request leaves
 * localhost), lands in the 2D correction screen and opens in 3D; without the ML model the
 * analysis still completes with CV + OCR.
 */
const fixture = (name: string) =>
  path.join(import.meta.dirname, "..", "tests", "fixtures", "plans", name);

async function upload(page: Page, file: string) {
  const external: string[] = [];
  await page.route(
    (url) => !["localhost", "127.0.0.1"].includes(url.hostname),
    (route) => {
      external.push(route.request().url());
      return route.abort();
    },
  );
  // The CV/OCR path is under test: a local vision model (Ollama) on this machine is ignored.
  await page.route("**/api/vlm/status", (route) =>
    route.fulfill({ json: { available: false, models: [] } }),
  );
  await page.goto("/");
  await page.getByTestId("upload-input").setInputFiles(fixture(file));
  await expect(page.getByTestId("import-result")).toBeVisible({ timeout: 120_000 });
  return external;
}

test("imports a clean plan image locally and opens it in 3D", async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const external = await upload(page, "01-temiz-2-1.png");
  const result = page.getByTestId("import-result");
  await expect(result).toContainText("6 oda");
  await expect(result).toContainText("Yapay zekâ: çalıştı · OCR: çalıştı");

  await page.getByTestId("import-open-editor").click();
  await expect(page.getByText(/\d+ duvar · 14 kapı\/pencere · 6 oda/)).toBeVisible();
  // Room labels are drawn on the canvas: check the saved draft instead.
  const names = await page.evaluate(async () => {
    const w = window as unknown as {
      __ev3dProjects: {
        current: () => Promise<{ plan: { floors: { rooms: { name: string }[] }[] } }>;
      };
    };
    return (await w.__ev3dProjects.current()).plan.floors[0]!.rooms.map((r) => r.name);
  });
  expect(names).toContain("Salon");
  await page.getByRole("button", { name: "3D'ye Geç" }).click();
  await expect(page.locator("canvas").first()).toBeVisible();
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});

test("falls back to CV + OCR when the ML model cannot be loaded", async ({ page }) => {
  test.setTimeout(120_000);
  await page.route("**/models/wall-seg-int8.onnx", (route) => route.fulfill({ status: 404 }));
  const external = await upload(page, "03-ilan-3-1.jpg");
  const result = page.getByTestId("import-result");
  await expect(result).toContainText("Yapay zekâ: model yok");
  await expect(result).toContainText("7 oda");
  await expect(result).toContainText("yüklenemedi");
  expect(external).toEqual([]);
});

test("turns a brochure plan into a furnished house", async ({ page }) => {
  test.setTimeout(180_000);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const external = await upload(page, "10-brosur-3-1.png");
  const result = page.getByTestId("import-result");
  await expect(result).toContainText("8 oda");
  await expect(result).toContainText("39 eşya");

  await page.getByTestId("import-open-editor").click();
  await expect(page.getByText(/\d+ duvar · 13 kapı\/pencere · 8 oda/)).toBeVisible();
  await page.getByRole("button", { name: "3D'ye Geç" }).click();
  await expect(page.locator("canvas").first()).toBeVisible();
  // What was drawn stands in the 3D house: beds, sofa, kitchen run, bath, balcony table.
  const count = () =>
    page.evaluate(() => {
      const w = window as unknown as {
        __ev3dFurniture?: {
          getState: () => { history: { present: { catalogId: string }[] } };
        };
      };
      const n: Record<string, number> = {};
      for (const f of w.__ev3dFurniture?.getState().history.present ?? [])
        n[f.catalogId] = (n[f.catalogId] ?? 0) + 1;
      return n;
    });
  await expect
    .poll(async () => Object.keys(await count()).length, { timeout: 30_000 })
    .toBeGreaterThan(20);
  expect(await count()).toMatchObject({
    bed_double: 2,
    bed_single: 1,
    sofa_modern: 1,
    dining_table_oak: 1,
    chair_oak: 9,
    kitchen_sink: 1,
    kitchen_hob: 1,
    fridge: 1,
    bathtub: 1,
    shower: 1,
    toilet: 2,
    bistro_table: 1,
  });
  expect(external).toEqual([]);
  expect(errors).toEqual([]);
});
