import { Hono } from "hono";

/**
 * Local vision model relay: the browser asks the local API, the API asks Ollama on this machine
 * (no CORS setup on the Ollama side, nothing leaves the computer). Only the chat call and the
 * model list are relayed.
 */
export interface VlmOptions {
  /** Ollama base URL; OLLAMA_HOST or http://127.0.0.1:11434. */
  host?: string;
  fetch?: typeof fetch;
}

export const DEFAULT_VLM_MODEL = "qwen3-vl:4b-instruct";

export function vlmRoute(opts: VlmOptions = {}) {
  const host = (opts.host ?? process.env.OLLAMA_HOST ?? "http://127.0.0.1:11434").replace(
    /\/$/,
    "",
  );
  const base = host.startsWith("http") ? host : `http://${host}`;
  const f = opts.fetch ?? fetch;
  const app = new Hono();

  app.get("/api/vlm/status", async (c) => {
    try {
      const res = await f(`${base}/api/tags`, { signal: AbortSignal.timeout(2000) });
      if (!res.ok) return c.json({ available: false, models: [] });
      const data = (await res.json()) as { models?: { name: string }[] };
      const models = (data.models ?? []).map((m) => m.name);
      return c.json({ available: true, models, default: DEFAULT_VLM_MODEL });
    } catch {
      return c.json({ available: false, models: [] });
    }
  });

  app.post("/api/vlm/chat", async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body.model !== "string" || !Array.isArray(body.messages))
      return c.json({ error: "Geçersiz istek." }, 400);
    try {
      const res = await f(`${base}/api/chat`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...body, stream: false }),
        signal: AbortSignal.timeout(150_000),
      });
      const text = await res.text();
      return new Response(text, {
        status: res.status,
        headers: { "content-type": "application/json" },
      });
    } catch {
      return c.json({ error: "Yerel görsel model (Ollama) çalışmıyor." }, 503);
    }
  });

  return app;
}
