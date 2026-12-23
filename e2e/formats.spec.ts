import { expect, test, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Faz 7 acceptance: every format (PDF vector + scanned, DXF with layer mapping, DWG through the
 * local server, SVG, IFC in both modes, GLB) imports from at least two fixture files. Plans
 * land in the 2D correction screen; models open straight in 3D.
 */
const dir = path.join(import.meta.dirname, "..", "tests", "fixtures", "formats");
const fixture = (fmt: string, name: string) => path.join(dir, fmt, name);
const expected = (fmt: string, name: string) =>
  JSON.parse(readFileSync(fixture(fmt, name.replace(/\.[^.]+$/, ".expected.json")), "utf8")) as {
    plan: { walls: unknown[]; openings: unknown[]; rooms: { name: string }[] };
  };

interface Draft {
  source: {
    format: string;
    model?: { unitScale: number; size: { x: number; y: number; z: number } };
  };
  floors: { walls: unknown[]; openings: unknown[]; rooms: { name: string }[] }[];
}
/** The imported plan, as saved in the current project (IndexedDB). */
const draft = (page: Page) =>
  page.evaluate(async () => {
    const w = window as unknown as {
      __ev3dProjects: { current: () => Promise<{ plan: unknown }> };
    };
    return (await w.__ev3dProjects.current()).plan as Draft;
  });

/** Opens the home page, blocks every non-local request and chooses the file. */
async function start(page: Page, fmt: string, name: string) {
  const external: string[] = [];
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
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
  await page.getByTestId("upload-input").setInputFiles(fixture(fmt, name));
  return { external, errors };
}

/** Result screen → 2D editor; checks the saved plan against the fixture's answer. */
async function expectPlan(page: Page, fmt: string, name: string, format = fmt) {
  const result = page.getByTestId("import-result");
  await expect(result).toBeVisible({ timeout: 90_000 });
  const exp = expected(fmt, name);
  await expect(result).toContainText(`${exp.plan.rooms.length} oda`);
  await page.getByTestId("import-open-editor").click();
  await expect(page.getByRole("button", { name: "3D'ye Geç" })).toBeVisible();
  const d = await draft(page);
  expect(d.source.format).toBe(format);
  const floor = d.floors[0]!;
  expect(floor.openings.length).toBeGreaterThanOrEqual(Math.floor(exp.plan.openings.length * 0.9));
  const names = floor.rooms.map((r) => r.name);
  for (const r of exp.plan.rooms) expect(names).toContain(r.name);
}

async function expectModel(page: Page, size: { x: number; z: number }) {
  await expect(page.getByTestId("import-result")).toBeVisible({ timeout: 90_000 });
  await page.getByTestId("import-open-viewer").click();
  await expect(page.locator("canvas").first()).toBeVisible();
  // Model plans cannot be edited as walls.
  await expect(page.getByRole("button", { name: "2D'de düzenle" })).toHaveCount(0);
  const d = await draft(page);
  expect(d.source.model).toBeTruthy();
  expect(d.source.model!.size.x).toBeCloseTo(size.x, 1);
  expect(d.source.model!.size.z).toBeCloseTo(size.z, 1);
  // Height above the detected floor: walls stand 2.7 m, nothing is buried below ground.
  expect(d.source.model!.size.y).toBeCloseTo(2.7, 1);
  await page.waitForFunction(() => {
    const c = document.querySelector("canvas");
    return !!c && c.width > 0;
  });
}

test.describe("PDF", () => {
  test("vector PDF", async ({ page }) => {
    const { external, errors } = await start(page, "pdf", "01-vektor-2-1.pdf");
    await expect(page.getByTestId("import-result")).toContainText("vektör çizim", {
      timeout: 60_000,
    });
    await expectPlan(page, "pdf", "01-vektor-2-1.pdf");
    expect(external).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("scanned PDF goes through the image pipeline", async ({ page }) => {
    test.setTimeout(180_000);
    const { external } = await start(page, "pdf", "02-taranmis-l.pdf");
    await expect(page.getByTestId("import-result")).toContainText("Taranmış sayfa", {
      timeout: 150_000,
    });
    await expectPlan(page, "pdf", "02-taranmis-l.pdf");
    expect(external).toEqual([]);
  });

  test("multi-page PDF asks for the plan page", async ({ page }) => {
    await start(page, "pdf", "03-iki-sayfa-l.pdf");
    await expect(page.getByTestId("pdf-pages")).toContainText("2 sayfa");
    await page.getByTestId("pdf-page-2").click();
    await expect(page.getByTestId("import-result")).toContainText("2 sayfadan 2. sayfa");
    await expectPlan(page, "pdf", "03-iki-sayfa-l.pdf");
  });
});

test.describe("DXF", () => {
  test("named layers and $INSUNITS are recognised", async ({ page }) => {
    const { external, errors } = await start(page, "dxf", "01-katmanli-2-1.dxf");
    await expect(page.getByTestId("dxf-units")).toHaveValue("1000");
    await expect(page.getByTestId("layer-A-WALL")).toHaveValue("wall");
    await page.getByTestId("dxf-continue").click();
    await expectPlan(page, "dxf", "01-katmanli-2-1.dxf");
    expect(external).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("unknown layer is mapped by the user, units guessed", async ({ page }) => {
    await start(page, "dxf", "02-katman-eslestir-l.dxf");
    await expect(page.getByTestId("dxf-layers")).toContainText("tanınmadı");
    await expect(page.getByTestId("dxf-continue")).toBeDisabled();
    await expect(page.getByTestId("dxf-units")).toHaveValue("100");
    await page.getByTestId("layer-KALIN").selectOption("wall");
    await page.getByTestId("dxf-continue").click();
    await expectPlan(page, "dxf", "02-katman-eslestir-l.dxf");
  });
});

test.describe("DWG", () => {
  for (const name of ["01-katmanli-2-1.dwg", "02-katman-eslestir-l.dwg"]) {
    test(`${name} is converted by the local server`, async ({ page }) => {
      await start(page, "dwg", name);
      await expect(page.getByTestId("dxf-layers")).toBeVisible({ timeout: 60_000 });
      if (name.startsWith("02")) await page.getByTestId("layer-KALIN").selectOption("wall");
      await page.getByTestId("dxf-continue").click();
      await expectPlan(page, "dwg", name);
    });
  }

  test("explains what to do when the server cannot convert", async ({ page }) => {
    await page.route("**/api/convert-dwg", (route) =>
      route.fulfill({
        status: 501,
        contentType: "application/json",
        body: JSON.stringify({ error: "Sunucuda DWG dönüştürücü (dwg2dxf) yok." }),
      }),
    );
    await start(page, "dwg", "01-katmanli-2-1.dwg");
    await expect(page.getByTestId("import-error")).toContainText("dwg2dxf");
  });
});

test.describe("SVG", () => {
  for (const name of ["01-cizgi-2-1.svg", "02-dolgu-l.svg"]) {
    test(name, async ({ page }) => {
      const { external, errors } = await start(page, "svg", name);
      await expectPlan(page, "svg", name);
      expect(external).toEqual([]);
      expect(errors).toEqual([]);
    });
  }
});

test.describe("IFC", () => {
  for (const name of ["01-ifc4-2-1.ifc", "02-ifc2x3-mm-l.ifc"]) {
    test(`${name} as an editable plan`, async ({ page }) => {
      const { external, errors } = await start(page, "ifc", name);
      await page.getByTestId("choice-plan").click();
      await expectPlan(page, "ifc", name);
      expect(external).toEqual([]);
      expect(errors).toEqual([]);
    });
  }

  test("model mode shows the IFC geometry in 3D", async ({ page }) => {
    const { external, errors } = await start(page, "ifc", "01-ifc4-2-1.ifc");
    await page.getByTestId("choice-model").click();
    await expectModel(page, { x: 11.25, z: 9.25 });
    expect(external).toEqual([]);
    expect(errors).toEqual([]);
  });
});

test.describe("GLB", () => {
  test("opens a model in metres in 3D and walks in it", async ({ page }) => {
    const { external, errors } = await start(page, "glb", "01-ev-2-1.glb");
    await expectModel(page, { x: 11.25, z: 9.25 });
    // Walking works without generated walls: the model's triangles are the collider.
    await page.getByRole("button", { name: "Gez", exact: true }).click();
    await page.waitForFunction(() => !!window.__ev3d?.player(), null, { timeout: 30_000 });
    expect(external).toEqual([]);
    expect(errors).toEqual([]);
  });

  test("converts a centimetre model raised above the origin", async ({ page }) => {
    await start(page, "glb", "02-cm-yukseltilmis-l.glb");
    await expect(page.getByTestId("import-result")).toContainText("cm biriminde", {
      timeout: 60_000,
    });
    await expectModel(page, { x: 13.25, z: 11.25 });
    const d = await draft(page);
    expect(d.source.model!.unitScale).toBe(0.01);
  });
});
