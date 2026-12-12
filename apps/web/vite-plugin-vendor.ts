import { createReadStream, existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Plugin } from "vite";

interface VendorDir {
  /** URL prefix, e.g. "/basis". */
  prefix: string;
  /** Resolves the package directory that holds the files. */
  dir: () => string;
  /** File names served from that directory. */
  include: RegExp;
}

const require = createRequire(import.meta.url);
const pkgDir = (name: string, from?: string) => {
  // Resolve the package entry and walk up to the folder containing its package.json.
  let dir = path.dirname(require.resolve(name, from ? { paths: [from] } : undefined));
  while (!existsSync(path.join(dir, "package.json"))) dir = path.dirname(dir);
  return dir;
};

/**
 * Runtime files that libraries load by URL (WASM, workers), served from the installed packages
 * in dev and copied into the build, so versions always match and nothing loads from a CDN:
 * three's Basis transcoder (KTX2), onnxruntime-web WASM, tesseract.js worker and core.
 */
export const VENDOR_DIRS: VendorDir[] = [
  {
    prefix: "/basis",
    dir: () => path.dirname(require.resolve("three/examples/jsm/libs/basis/basis_transcoder.js")),
    include: /^basis_transcoder\.(js|wasm)$/,
  },
  {
    prefix: "/ort",
    dir: () => path.join(pkgDir("onnxruntime-web"), "dist"),
    include: /^ort-wasm.*\.(wasm|mjs)$/,
  },
  {
    prefix: "/tesseract",
    dir: () => path.join(pkgDir("tesseract.js"), "dist"),
    include: /^worker\.min\.js$/,
  },
  {
    prefix: "/tesseract-core",
    dir: () => pkgDir("tesseract.js-core", pkgDir("tesseract.js")),
    include: /^tesseract-core.*\.(wasm|wasm\.js)$/,
  },
];

const TYPES: Record<string, string> = {
  ".wasm": "application/wasm",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
};

export function vendorAssets(dirs: VendorDir[] = VENDOR_DIRS): Plugin {
  return {
    name: "ev3d-vendor-assets",
    configureServer(server) {
      for (const d of dirs) {
        server.middlewares.use(d.prefix, (req, res, next) => {
          const name = (req.url ?? "").replace(/^\//, "").split("?")[0]!;
          if (!d.include.test(name)) return next();
          const file = path.join(d.dir(), name);
          if (!existsSync(file)) return next();
          res.setHeader("Content-Type", TYPES[path.extname(name)] ?? "application/octet-stream");
          // Worker scripts (WASM threads) need their own COEP under cross-origin isolation.
          res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
          res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
          createReadStream(file).pipe(res);
        });
      }
    },
    generateBundle() {
      for (const d of dirs) {
        const dir = d.dir();
        for (const name of readdirSync(dir).filter((n) => d.include.test(n))) {
          this.emitFile({
            type: "asset",
            fileName: `${d.prefix.slice(1)}/${name}`,
            source: readFileSync(path.join(dir, name)),
          });
        }
      }
    },
  };
}
