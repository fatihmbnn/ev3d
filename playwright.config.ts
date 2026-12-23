import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  // One worker: the scenes share one GPU, and the physics tests are timing sensitive.
  workers: 1,
  reporter: "list",
  use: {
    baseURL: "http://localhost:5173",
    trace: "on-first-retry",
    // Headless Chromium falls back to software WebGL (≈2 FPS with post-processing). Use the
    // hardware GPU through ANGLE; machines without one still fall back to SwiftShader.
    // Fresh imports build themselves on screen; tests want the finished house at once.
    contextOptions: { reducedMotion: "reduce" },
    launchOptions: { args: ["--use-angle=default", "--enable-gpu", "--ignore-gpu-blocklist"] },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "pnpm --filter @ev3d/web dev",
      url: "http://localhost:5173",
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      // DWG conversion (Faz 7) runs on the local API.
      command: "pnpm --filter @ev3d/api dev",
      url: "http://localhost:8787/api/health",
      reuseExistingServer: true,
      timeout: 60_000,
    },
  ],
});
