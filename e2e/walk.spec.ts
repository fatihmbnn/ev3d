import { devices, expect, test, type Page } from "@playwright/test";

const player = (page: Page) =>
  page.evaluate(() => window.__ev3d?.player() ?? null) as Promise<{
    x: number;
    y: number;
    z: number;
  } | null>;

const teleport = (page: Page, x: number, z: number, yaw: number) =>
  page.evaluate(([x, z, yaw]) => window.__ev3d!.teleport(x!, z!, yaw!), [x, z, yaw]);

async function enterWalk(page: Page, sample = "2+1") {
  await page.goto(`/?sample=${sample}`);
  await page.getByRole("button", { name: "Gez", exact: true }).click();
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

  test("doors close behind the walker, open on approach and by hand", async ({ page }) => {
    await enterWalk(page);
    // Kitchen door of the sample: opening on the wall z = 5 at x = 7.3.
    const id = await page.evaluate(async () => {
      const plan = (await (await fetch("/samples/daire-2-1.json")).json()) as {
        floors: {
          walls: { id: string; a: { x: number; y: number }; b: { x: number; y: number } }[];
          openings: { id: string; wallId: string; type: string; offset: number }[];
        }[];
      };
      const f = plan.floors[0]!;
      return f.openings.find((o) => {
        const w = f.walls.find((x) => x.id === o.wallId)!;
        const len = Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y);
        const x = w.a.x + ((w.b.x - w.a.x) * o.offset) / len;
        return w.a.y === 5 && w.b.y === 5 && o.type === "door" && Math.abs(x - 7.3) < 0.3;
      })!.id;
    });
    const door = () => page.evaluate((id) => window.__ev3d!.door(id), id);
    await expect.poll(door, { timeout: 10_000 }).toBe(0);

    await teleport(page, 7.3, 6.4, 0);
    await expect(page.getByTestId("door-hint")).toHaveAttribute("data-door", id);
    await expect(page.getByTestId("door-hint")).toContainText("Kapıyı aç");
    await page.keyboard.press("KeyE");
    await expect(page.getByTestId("door-hint")).toContainText("Kapıyı kapat");
    await expect.poll(door).toBe(1);
    await page.keyboard.press("KeyE");
    await expect.poll(door).toBe(0);

    await page.keyboard.down("KeyW");
    await expect.poll(async () => (await player(page))!.z, { timeout: 10_000 }).toBeLessThan(4.6);
    await page.keyboard.up("KeyW");
    expect(await door()).toBeGreaterThan(0.4);
    await teleport(page, 9, 6.5, 0);
    await expect.poll(door, { timeout: 10_000 }).toBe(0);
  });

  test("walks at an even speed in the open", async ({ page }) => {
    await enterWalk(page);
    // A circle of 0.9 m in the middle of the living room.
    await teleport(page, 4.1, 7, 0);
    const speed = await page.evaluate(async () => {
      const { player, input } = window.__ev3d!;
      const track: { t: number; x: number; z: number }[] = [];
      input.keys.add("KeyW");
      await new Promise<void>((done) => {
        const frame = (t: number) => {
          const last = track.at(-1);
          if (last) input.lookYaw += ((t - last.t) / 1000) * (1.6 / 0.9);
          const p = player()!;
          track.push({ t, x: p.x, z: p.z });
          if (t - track[0]!.t < 3500) requestAnimationFrame(frame);
          else done();
        };
        requestAnimationFrame(frame);
      });
      input.keys.clear();
      // Metres per second over 0.1 s, once the walk is up to speed.
      const speeds: number[] = [];
      for (let i = 0, j = 0; i < track.length; i++) {
        while (track[i]!.t - track[j]!.t > 100) j++;
        const [a, b] = [track[j]!, track[i]!];
        if (a.t - track[0]!.t < 700 || i - j < 3) continue;
        speeds.push((Math.hypot(b.x - a.x, b.z - a.z) / (b.t - a.t)) * 1000);
      }
      return { min: Math.min(...speeds), mean: speeds.reduce((s, v) => s + v, 0) / speeds.length };
    });
    expect(speed.mean).toBeGreaterThan(1.5);
    expect(speed.min).toBeGreaterThan(1.2);
  });

  test("moving the mouse while the camera flies in does not turn the view", async ({ page }) => {
    await page.goto("/?sample=2+1");
    await page.waitForFunction(() => "__ev3dRig" in window);
    // The mouse lock itself needs a real window: only its answer is put in place here.
    await page.evaluate(() => {
      interface Rig {
        store: { getState(): { canvas: HTMLCanvasElement } };
      }
      const { canvas } = (window as unknown as { __ev3dRig: Rig }).__ev3dRig.store.getState();
      Object.defineProperty(document, "pointerLockElement", { get: () => canvas });
    });
    /** Turns the mouse until the walk begins; degrees between the start and the first view. */
    const turnedOnArrival = () =>
      page.evaluate(async () => {
        interface Rig {
          store: { getState(): { walkReady: boolean; spawn: { yaw: number } | null } };
        }
        const { store } = (window as unknown as { __ev3dRig: Rig }).__ev3dRig;
        while (!store.getState().walkReady) {
          document.dispatchEvent(new MouseEvent("mousemove", { movementX: 10 }));
          await new Promise((r) => setTimeout(r, 8));
        }
        await new Promise((r) => setTimeout(r, 200));
        const yaw = window.__ev3d!.player()!.yaw;
        return (Math.abs(yaw - store.getState().spawn!.yaw) * 180) / Math.PI;
      });
    await page.getByRole("button", { name: "Gez", exact: true }).click();
    expect(await turnedOnArrival()).toBeLessThan(5);
    // The second time the physics are loaded and the mouse is heard during the whole flight.
    await page.getByRole("button", { name: "Maket" }).click();
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: "Gez", exact: true }).click();
    expect(await turnedOnArrival()).toBeLessThan(5);
  });

  test("furniture stands in the way, but no room is closed off", async ({ page }) => {
    await enterWalk(page, "2+1-esyali");
    // The bed of the first bedroom reaches from x = 0.13 to 2.24 at z = 1.6.
    await teleport(page, 3, 1.6, Math.PI / 2);
    await page.waitForTimeout(500);
    await page.keyboard.down("KeyW");
    await page.waitForTimeout(1500);
    await page.keyboard.up("KeyW");
    const p = (await player(page))!;
    expect(p.x).toBeGreaterThan(2.35);
    expect(p.x).toBeLessThan(2.7);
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

  test("every button of the 3D screen can be reached on a phone", async ({ page }) => {
    await page.goto("/?sample=2+1-esyali");
    await expect(page.getByTestId("play-tour")).toBeVisible();
    // Buttons off the screen or under a panel.
    const covered = () =>
      page.evaluate(() =>
        [...document.querySelectorAll("button")]
          .filter((b) => b.getBoundingClientRect().width > 0)
          .filter((b) => {
            const r = b.getBoundingClientRect();
            const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
            return !top || !b.contains(top);
          })
          .map((b) => b.textContent),
      );
    expect(await covered()).toEqual([]);
    await page.getByTestId("scene-settings").tap();
    await page.getByRole("button", { name: "Gece" }).tap();
    await expect(page.getByTestId("time-value")).toHaveText("22:00");
    expect(await covered()).toEqual([]);
  });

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
