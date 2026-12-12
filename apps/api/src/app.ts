import { Hono } from "hono";
import { convertDwgRoute } from "./routes/convertDwg";

export const app = new Hono();

app.get("/api/health", (c) => c.json({ ok: true }));
app.route("/", convertDwgRoute());
