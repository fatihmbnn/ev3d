import { expect, test, type Page } from "@playwright/test";

/** Everything the page says: visible text, labels, tooltips and placeholders. */
const words = (page: Page) =>
  page.evaluate(() => {
    const out = new Set(document.body.innerText.split("\n"));
    for (const el of document.querySelectorAll("*"))
      for (const a of ["aria-label", "title", "placeholder", "alt", "aria-valuetext"])
        out.add(el.getAttribute(a) ?? "");
    // The switch names the other language.
    out.delete("Türkçeye geç");
    return [...out].map((s) => s.trim()).filter(Boolean);
  });

async function expectEnglish(page: Page, screen: string) {
  const all = await words(page);
  if (process.env.SHOW_WORDS) console.log(`${screen}: ${all.join(" | ")}`);
  expect(
    all.filter((s) => /[çğışöüÇĞİŞÖÜ]/.test(s)),
    screen,
  ).toEqual([]);
}

test("the language switch changes the page and is remembered", async ({ page }) => {
  await page.goto("/");
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toHaveText("Çizimden eve");
  await page.getByTestId("lang-switch").click();
  await expect(title).toHaveText("From drawing to home");
  await expect(page.locator("html")).toHaveAttribute("lang", "en");
  await expectEnglish(page, "home");

  await page.reload();
  await expect(title).toHaveText("From drawing to home");
  await page.getByTestId("lang-switch").click();
  await expect(title).toHaveText("Çizimden eve");
  await expect(page.locator("html")).toHaveAttribute("lang", "tr");
});

test("the 3D screen is all English", async ({ page }) => {
  await page.goto("/?sample=2%2B1-esyali&lang=en");
  await expect(page.locator("canvas")).toBeVisible();
  await page.getByTestId("toggle-catalog").click();
  await expect(page.getByTestId("catalog-item-sofa_01")).toContainText("Three-seat sofa");
  // The search knows both languages.
  const search = page.getByLabel("Search the catalogue");
  await search.fill("bathtub");
  await expect(page.locator('[data-testid^="catalog-item-"]')).toHaveCount(1);
  await search.fill("küvet");
  await expect(page.getByTestId("catalog-item-bathtub")).toBeVisible();
  await search.fill("");
  await expectEnglish(page, "catalog");

  await page.getByTestId("furnish-empty").click();
  await page.getByTestId("catalog-item-sofa_01").click();
  await expect(page.getByTestId("furniture-name")).toHaveText("Three-seat sofa");
  await page.getByTestId("decor-menu").click();
  await expectEnglish(page, "item and styles");
  await page.getByTestId("export-menu").click();
  await expectEnglish(page, "export");

  // Switching in the middle keeps the work.
  await page.getByTestId("lang-switch").click();
  await expect(page.getByTestId("furniture-name")).toHaveText("Üçlü Kanepe");
});

test("the editor, the import and the projects are all English", async ({ page }) => {
  await page.goto("/?lang=en");
  await page
    .getByTestId("upload-input")
    .setInputFiles("tests/fixtures/formats/dxf/02-katman-eslestir-l.dxf");
  await expect(page.getByTestId("dxf-layers")).toBeVisible();
  await expectEnglish(page, "layers");
  await page.getByLabel("Layer KALIN").selectOption("wall");
  await page.getByLabel("Layer KAPI").selectOption("door");
  await page.getByLabel("Layer PENCERE").selectOption("window");
  await page.getByLabel("Layer YAZI").selectOption("text");
  await page.getByTestId("dxf-continue").click();
  await expect(page.getByTestId("import-result")).toBeVisible();
  await expectEnglish(page, "import result");
  await page.getByTestId("import-open-editor").click();
  await expect(page.getByTestId("plan-canvas")).toBeVisible();
  await expectEnglish(page, "editor");
  for (const key of ["w", "x", "e", "d", "p", "r", "k"]) {
    await page.keyboard.press(key);
    await expectEnglish(page, `editor, tool ${key}`);
  }
  await page.getByRole("button", { name: "Go to 3D" }).click();
  await expect(page.locator("canvas")).toBeVisible();

  await page.goto("/?lang=en");
  await page.getByTestId("open-projects").click();
  await expect(page.getByTestId("project-card")).toHaveCount(1);
  await expectEnglish(page, "projects");
});

test("the switch can be reached on a phone", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const page = await context.newPage();
  for (const path of ["/", "/?sample=2%2B1-esyali"]) {
    await page.goto(path);
    await expect(page.getByTestId("lang-switch")).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      360,
    );
  }
  await context.close();
});
