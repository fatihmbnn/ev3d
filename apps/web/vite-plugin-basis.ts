import { createReadStream, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { Plugin } from "vite";

const FILES = ["basis_transcoder.js", "basis_transcoder.wasm"];

/**
 * Serves three's Basis Universal transcoder (needed by KTX2Loader) at /basis/ in dev and emits it
 * into the build, so the version always matches the installed three and nothing loads from a CDN.
 */
export function basisTranscoder(): Plugin {
  const require = createRequire(import.meta.url);
  const dir = path.dirname(require.resolve("three/examples/jsm/libs/basis/basis_transcoder.js"));
  return {
    name: "ev3d-basis-transcoder",
    configureServer(server) {
      server.middlewares.use("/basis", (req, res, next) => {
        const name = (req.url ?? "").replace(/^\//, "").split("?")[0]!;
        if (!FILES.includes(name)) return next();
        res.setHeader(
          "Content-Type",
          name.endsWith(".wasm") ? "application/wasm" : "text/javascript",
        );
        createReadStream(path.join(dir, name)).pipe(res);
      });
    },
    generateBundle() {
      for (const name of FILES) {
        this.emitFile({
          type: "asset",
          fileName: `basis/${name}`,
          source: readFileSync(path.join(dir, name)),
        });
      }
    },
  };
}
