// Captures the build-up of the sample house as frames with a transparent background, for the
// home page. Needs `pnpm dev`. Usage: node tools/home/capture-frames.mjs <outDir> [frames]
// Each frame is rendered four times; tools/home/compose-frames.py turns them into one image.
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";

const out = process.argv[2];
const COUNT = Number(process.argv[3] ?? 40);
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  args: ["--use-angle=default", "--enable-gpu", "--ignore-gpu-blocklist"],
});
const page = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
await page.goto("http://localhost:5173/?sample=2+1-esyali&quality=high&time=14");
await page.getByTestId("play-buildup").waitFor({ timeout: 30_000 });
await page.waitForTimeout(6000);
// Nothing but the canvas.
await page.addStyleTag({
  content: `header, main > :not(:has(canvas)):not(canvas) { display: none !important }`,
});
await page.evaluate(() => {
  // The build-up ends in the current view: show the living room and the kitchen in front.
  const c = window.__ev3dRig.controls();
  const [p, t] = [c.camera.position.clone(), c.camera.position.clone()];
  c.getPosition(p);
  c.getTarget(t);
  // A little further away, so that the sheet of paper stays inside the picture.
  const [x, y, z] = [t.x - (p.x - t.x) * 1.3, t.y + (p.y - t.y) * 1.3, t.z - (p.z - t.z) * 1.3];
  void c.setLookAt(x, y, z, t.x, t.y, t.z, false);
  window.__ev3dSeek = 0;
});
await page.waitForTimeout(500);
await page.evaluate(() => document.querySelector('[data-testid="play-buildup"]').click());
await page.waitForTimeout(2500);

/** Shows one of the four versions of the scene and waits until it is on the screen. */
const pass = (name) =>
  page.evaluate(async (name) => {
    const { scene, invalidate } = window.__ev3dRig.three();
    const house = scene.getObjectByName("ev3d-export");
    const others = scene.children.filter((c) => c.isMesh);
    const ground = others.find((m) => m.geometry.type === "CircleGeometry");
    const paper = others.find((m) => m.geometry.type === "PlaneGeometry");
    window.__sky ??= scene.background.clone();
    const matte = name.endsWith("white") || name.endsWith("black");
    ground.visible = !matte;
    house.visible = !name.startsWith("empty");
    if (paper) paper.visible = house.visible;
    scene.background.set(
      name.endsWith("white") ? 0xffffff : name.endsWith("black") ? 0x000000 : window.__sky,
    );
    for (let i = 0; i < 4; i++) {
      invalidate();
      await new Promise(requestAnimationFrame);
    }
  }, name);

const total = await page.evaluate(
  async () => (await import("/src/features/viewer/buildup/buildup.ts")).buildupNow().timeline.total,
);
console.log("seconds", total);
const shoot = async (file, name) => {
  await pass(name);
  await page.screenshot({ path: `${out}/${file}-${name}.png` });
};
await shoot("bg", "empty-white");
await shoot("bg", "empty-black");
for (let i = 0; i < COUNT; i++) {
  if (i === COUNT - 1) {
    // Last frame: the show is over and the walls in front have gone down.
    await page.evaluate(() => delete window.__ev3dSeek);
    await page.waitForTimeout(3000);
  } else {
    await page.evaluate((t) => (window.__ev3dSeek = t), (total * 0.995 * i) / (COUNT - 2));
    await page.waitForTimeout(40);
  }
  for (const name of ["full", "empty", "white", "black"]) {
    await shoot(String(i).padStart(2, "0"), name);
  }
}
await browser.close();
