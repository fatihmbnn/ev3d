import { serve } from "@hono/node-server";
import { app } from "./app";

// API_PORT, not PORT: tools that start `pnpm dev` set PORT for the web dev server.
const port = Number(process.env.API_PORT ?? 8787);

serve({ fetch: app.fetch, port }, (info) => {
  console.log(`EV3D API listening on http://localhost:${info.port}`);
});
