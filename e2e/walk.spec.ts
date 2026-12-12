import { devices, expect, test, type Page } from "@playwright/test";

const player = (page: Page) =>
  page.evaluate(() => window.__ev3d?.player() ?? null) as Promise<{
    x: number;
    y: number;
    z: number;
  } | null>;

const teleport = (page: Page, x: number, z: number, yaw: number) =>
  page.evaluate(([x, z, yaw]) => window.__ev3d!.teleport(x!, z!, yaw!), [x, z, yaw]);

async function enterWalk(page: Page) {
  await page.goto("/?sample=2+1");
  await page.getByRole("button", { name: "Gez" }).click();
  await expect(page.locator('[data-walk-ready="true"]')).toBeAttached({ timeout: 15_000 });
  await expect.poll(() => player(page), { timeout: 20_000 }).not.toBeNull();
}

test.describe("walk mode (desktop)", () => {
  test("walls block the player, doors let it through, ESC exits", async ({ page }) => {
    await enterWalk(page);

    // Kitchen, facing north at x = 9: the hall wall (z = 5) has no door there.
    await teleport(page, 9, 6.5, 0);
    await page.keyboard.down("KeyW");
    await expect.poll(async () => (await player(page))!.z, { timeout: 10_000 }).toBeLessThan(5.6);
    await page.waitForTimeout(1500);
    await page.keyboard.up("KeyW");
    const blocked = (await player(page))!;
    expect(blocked.z).toBeGreaterThan(5 + 0.06 + 0.25 - 0.02);
    expect(blocked.y).toBeGreaterThan(0.8);

    // Same room at x = 7.3: walks through the kitchen door into the hall.
    await teleport(page, 7.3, 6.5, 0);
    await page.keyboard.down("KeyW");
    await expect.poll(async () => (await player(page))!.z, { timeout: 10_000 }).toBeLessThan(4.9);
    await page.keyboard.up("KeyW");

    await page.keyboard.press("Escape");
    await expect(page.getByRole("button", { name: "Maket" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect.poll(() => player(page)).toBeNull();
  });

  test("switches to the top view", async ({ page }) => {
    await page.goto("/?sample=2+1");
    await page.getByRole("button", { name: "Kuşbakışı" }).click();
    await expect(page.getByRole("button", { name: "Kuşbakışı" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.getByText("Sürükle: kaydır")).toBeVisible();
  });
});

test.describe("walk mode (mobile)", () => {
  // defaultBrowserType cannot be set per describe block; the rest emulates the phone.
  const pixel: Partial<(typeof devices)["Pixel 7"]> = { ...devices["Pixel 7"] };
  delete pixel.defaultBrowserType;
  test.use(pixel);

  test("the virtual joystick walks the player through a door", async ({ page }) => {
    await enterWalk(page);
    await expect(page.getByTestId("joystick-zone")).toBeVisible();
    await expect(page.getByRole("button", { name: "Çık" })).toBeVisible();

    await teleport(page, 7.3, 6.5, 0);
    const zone = (await page.getByTestId("joystick-zone").boundingBox())!;
    const x = zone.x + zone.width / 2;
    const y = zone.y + zone.height * 0.7;
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, ty: number) =>
      cdp.send("Input.dispatchTouchEvent", {
        type,
        touchPoints: type === "touchEnd" ? [] : [{ x, y: ty, id: 1 }],
      });
    await touch("touchStart", y);
    for (let i = 1; i <= 10; i++) await touch("touchMove", y - i * 8); // push up = forward
    await expect.poll(async () => (await player(page))!.z, { timeout: 10_000 }).toBeLessThan(4.9);
    await touch("touchEnd", y);

    await page.getByRole("button", { name: "Çık" }).tap();
    await expect(page.getByRole("button", { name: "Maket" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
  });
});
