import { expect, test, type Page } from "@playwright/test";

/** Share of the home page picture that is covered by the house. */
const covered = (page: Page) =>
  page.getByTestId("house-build").evaluate((el) => {
    const c = el.querySelector("canvas")!;
    const { data } = c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
    let n = 0;
    for (let i = 3; i < data.length; i += 4) if (data[i]! > 128) n++;
    return n / (data.length / 4);
  });
const picture = (page: Page) =>
  page.getByTestId("house-build").evaluate((el) => el.querySelector("canvas")!.toDataURL());

test("the ruler on the home page builds the sample house", async ({ page }) => {
  await page.goto("/");
  const ruler = page.getByRole("slider", { name: "Evi kur" });
  // Reduced motion: the finished house stands there at once.
  await expect(ruler).toHaveAttribute("aria-valuetext", "Ev hazır");
  await expect.poll(() => covered(page)).toBeGreaterThan(0.2);
  const house = await picture(page);

  await ruler.fill("0");
  await expect(ruler).toHaveAttribute("aria-valuetext", "Çizim");
  await expect.poll(() => picture(page)).not.toBe(house);
  await ruler.press("End");
  await expect.poll(() => picture(page)).toBe(house);
});

test("the house builds itself once and lets go when the ruler is touched", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "no-preference" });
  const page = await context.newPage();
  await page.goto("/");
  const ruler = page.getByRole("slider", { name: "Evi kur" });
  await expect.poll(async () => Number(await ruler.inputValue())).toBeGreaterThan(0.1);
  await ruler.fill("0.5");
  await page.waitForTimeout(400);
  await expect(ruler).toHaveValue("0.5");
  await context.close();
});

test("the home page fits a phone", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 360, height: 740 } });
  const page = await context.newPage();
  await page.goto("/");
  await expect(page.getByTestId("upload-zone")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await context.close();
});
