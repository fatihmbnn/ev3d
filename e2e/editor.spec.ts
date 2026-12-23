import { expect, test, type Page } from "@playwright/test";

/**
 * Faz 4 acceptance: an empty canvas → a 3-room house → 3D, well within 2 minutes.
 * Drawing uses the keyboard length entry (type metres + Enter) the way a user would.
 */
async function canvasBox(page: Page) {
  const box = await page.getByTestId("plan-canvas").boundingBox();
  if (!box) throw new Error("canvas not visible");
  return box;
}

test("draws a 3-room house from an empty canvas and opens it in 3D", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const started = Date.now();

  await page.goto("/");
  await page.getByRole("button", { name: /Boş plan çiz/ }).click();
  await expect(page.getByText("0 duvar")).toBeVisible();
  const box = await canvasBox(page);
  // Default view: 50 px/m, origin at the canvas' (80, 80). World → page coordinates:
  const at = (x: number, y: number) => ({ x: box.x + 80 + x * 50, y: box.y + 80 + y * 50 });
  const click = async (x: number, y: number) => {
    const p = at(x, y);
    await page.mouse.move(p.x, p.y);
    await page.mouse.click(p.x, p.y);
  };
  /** Points the mouse in a direction and types the length. */
  const segment = async (toward: [number, number], metres: string) => {
    const p = at(...toward);
    await page.mouse.move(p.x, p.y);
    await page.keyboard.type(metres);
    await page.keyboard.press("Enter");
  };

  // Exterior 8 × 6 m rectangle (wall tool and exterior kind are the defaults on an empty plan).
  await click(0, 0);
  await segment([5, 0], "8");
  await segment([8, 4], "6");
  await segment([3, 6], "8");
  await click(0, 0); // close onto the first corner
  await expect(page.getByText("4 duvar · 0 kapı/pencere · 1 oda")).toBeVisible();

  // Interior walls: x = 5 from top to bottom, then x = 5 → 8 at y = 3.
  await page.getByRole("button", { name: /^İç/ }).click();
  await click(5, 0);
  await click(5, 6);
  await page.keyboard.press("Escape");
  await click(5, 3);
  await click(8, 3);
  await page.keyboard.press("Escape");
  await expect(page.getByText(/· 3 oda/)).toBeVisible();

  // A door in each interior wall, a window on the outside.
  await page.keyboard.press("d");
  await click(5, 1.5);
  await click(6.5, 3);
  await page.keyboard.press("p");
  await click(2.5, 0);
  await expect(page.getByText(/3 kapı\/pencere · 3 oda/)).toBeVisible();

  // Name a room.
  await page.keyboard.press("r");
  await click(2.5, 3);
  const name = page.getByRole("textbox", { name: "İsim" });
  await name.fill("Salon");
  await name.press("Enter");

  // Undo / redo the last change.
  await page.keyboard.press("Escape");
  await page.locator("body").click({ position: { x: 5, y: 5 } }); // blur the input
  await page.keyboard.press("Control+z");
  await page.keyboard.press("Control+Shift+z");

  await page.getByRole("button", { name: "3D'ye Geç" }).click();
  await expect(page).toHaveURL(/view=draft/);
  await expect(page.getByRole("button", { name: "2D'de düzenle" })).toBeVisible();
  await expect(page.locator("canvas")).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(Date.now() - started).toBeLessThan(120_000);

  // And back to 2D with the same plan (the draft is kept).
  await page.getByRole("button", { name: "2D'de düzenle" }).click();
  await expect(page.getByText(/3 kapı\/pencere · 3 oda/)).toBeVisible();
  expect(errors).toEqual([]);
});

test("asks before opening 3D when walls are left open", async ({ page }) => {
  await page.goto("/?edit=new");
  const box = await canvasBox(page);
  const p = (x: number, y: number) => ({ x: box.x + 80 + x * 50, y: box.y + 80 + y * 50 });
  await page.mouse.click(p(0, 0).x, p(0, 0).y);
  await page.mouse.click(p(4, 0).x, p(4, 0).y);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "3D'ye Geç" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("2 duvar ucu açıkta");
  await dialog.getByRole("button", { name: "Düzenlemeye dön" }).click();
  await expect(dialog).toHaveCount(0);
  // Still in the editor (a new plan is saved as a project, so the URL points at it).
  await expect(page).toHaveURL(/\?edit=?&p=p[0-9a-z]+$/);
  await expect(page.getByRole("button", { name: "3D'ye Geç" })).toBeVisible();
});

test("keeps what is drawn while a new plan gets its own address", async ({ page }) => {
  // A slow disk: reading a project back takes a while.
  let slowed = false;
  await page.route("**/features/projects/store.ts*", async (route) => {
    const response = await route.fetch();
    const code = await response.text();
    const body = code.replace(
      /export async function openProject\([^)]*\)\s*\{/,
      "$& await new Promise((r) => setTimeout(r, 700));",
    );
    slowed = body !== code;
    await route.fulfill({ response, body });
  });
  await page.goto("/?edit=new");
  await expect(page).toHaveURL(/&p=p[0-9a-z]+$/);
  expect(slowed).toBe(true);
  const box = await canvasBox(page);
  await page.mouse.click(box.x + 80, box.y + 80);
  await page.mouse.click(box.x + 280, box.y + 80);
  await page.keyboard.press("Escape");
  await expect(page.getByText(/^1 duvar/)).toBeVisible();
  await page.waitForTimeout(1200);
  await expect(page.getByText(/^1 duvar/)).toBeVisible();
  // And it is saved.
  await expect(page.getByTestId("save-status")).toHaveText("Kaydedildi");
  await page.reload();
  await expect(page.getByText(/^1 duvar/)).toBeVisible();
});

test("furniture shows in 2D and can be moved, turned and deleted there", async ({ page }) => {
  await page.goto("/?sample=2+1-esyali");
  await page.getByRole("button", { name: "2D'de düzenle" }).click();
  await expect(page.getByText("Planda göster (50)")).toBeVisible({ timeout: 15_000 });
  const box = await canvasBox(page);
  const at = async (x: number, z: number) => {
    const v = await page.evaluate(() => {
      interface Store {
        getState(): { view: { x: number; y: number; scale: number } };
      }
      return (window as unknown as { __ev3dEditor: Store }).__ev3dEditor.getState().view;
    });
    return { x: box.x + v.x + x * v.scale, y: box.y + v.y + z * v.scale };
  };
  const item = (id: string) =>
    page.evaluate((id) => {
      interface F {
        id: string;
        position: { x: number; z: number };
        rotationY: number;
      }
      interface Store {
        getState(): { history: { present: { floors: { furniture: F[] }[] } } };
      }
      const list = (window as unknown as { __ev3dEditor: Store }).__ev3dEditor.getState().history
        .present.floors[0]!.furniture;
      const f = list.find((x) => x.id === id);
      return f && { x: f.position.x, z: f.position.z, turn: f.rotationY };
    }, id);
  const drag = async (from: [number, number], to: [number, number]) => {
    const a = await at(...from);
    const b = await at(...to);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 });
    await page.mouse.move(b.x, b.y, { steps: 4 });
    await page.mouse.up();
  };
  const chair = "demo-26-lounge_chair";

  // A free spot in the living room, then onto the sofa: it goes back.
  await drag([3, 8.25], [2.2, 6.3]);
  expect((await item(chair))!.x).toBeCloseTo(2.2, 1);
  expect((await item(chair))!.z).toBeCloseTo(6.3, 1);
  await expect(page.getByText("Eşya", { exact: true })).toBeVisible();
  const moved = await item(chair);
  await drag([2.2, 6.3], [5.9, 7.3]);
  expect(await item(chair)).toEqual(moved);
  await expect(page.getByText(/yerine döndü/)).toBeVisible();

  await page.getByRole("button", { name: "Sola döndür" }).click();
  expect((await item(chair))!.turn).toBeCloseTo(-Math.PI / 2, 2);

  // Delete and undo; hidden furniture is not picked, the room behind it is.
  await page.keyboard.press("Delete");
  expect(await item(chair)).toBeUndefined();
  await page.keyboard.press("Control+z");
  expect((await item(chair))!.x).toBeCloseTo(2.2, 1);
  await page.getByRole("checkbox", { name: /Planda göster/ }).uncheck();
  const p = await at(2.2, 6.3);
  await page.mouse.click(p.x, p.y);
  await expect(page.getByRole("textbox", { name: "İsim" })).toHaveValue("Salon");

  // 3D gets the new place.
  await page.getByRole("button", { name: "3D'ye Geç" }).click();
  await expect(page).toHaveURL(/view=draft/);
  await expect
    .poll(
      () =>
        page.evaluate((id) => {
          interface Store {
            getState(): { history: { present: { id: string; position: { x: number } }[] } };
          }
          const s = (window as unknown as { __ev3dFurniture?: Store }).__ev3dFurniture;
          return s?.getState().history.present.find((f) => f.id === id)?.position.x;
        }, chair),
      { timeout: 15_000 },
    )
    .toBeCloseTo(2.2, 1);
});
