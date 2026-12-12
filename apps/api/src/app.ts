import { Hono } from "hono";
import { convertDwgRoute } from "./routes/convertDwg";
import { vlmRoute } from "./routes/vlm";

export const app = new Hono();

app.get("/api/health", (c) => c.json({ ok: true }));
app.route("/", convertDwgRoute());
app.route("/", vlmRoute());
