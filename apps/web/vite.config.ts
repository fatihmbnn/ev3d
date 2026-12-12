import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { vendorAssets } from "./vite-plugin-vendor.ts";

// Cross-origin isolation: lets onnxruntime-web use WASM threads (SharedArrayBuffer). Everything
// the app loads is same-origin, so require-corp blocks nothing. Production hosting needs the same.
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  plugins: [react(), tailwindcss(), vendorAssets()],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
  },
  preview: { headers: isolation },
  worker: { format: "es" },
  server: {
    headers: isolation,
    port: 5173,
    proxy: { "/api": "http://localhost:8787" },
  },
});
