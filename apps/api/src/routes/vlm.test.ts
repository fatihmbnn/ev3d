import { describe, expect, it } from "vitest";
import { vlmRoute } from "./vlm";

const json = (v: unknown, status = 200) =>
  new Response(JSON.stringify(v), { status, headers: { "content-type": "application/json" } });

describe("local VLM relay", () => {
  it("lists the local models", async () => {
    const app = vlmRoute({
      fetch: (async () => json({ models: [{ name: "qwen3-vl:4b" }] })) as typeof fetch,
    });
    const r = (await (await app.request("/api/vlm/status")).json()) as {
      available: boolean;
      models: string[];
    };
    expect(r).toMatchObject({ available: true, models: ["qwen3-vl:4b"] });
  });

  it("reports Ollama missing instead of failing", async () => {
    const app = vlmRoute({
      fetch: (async () => {
        throw new Error("ECONNREFUSED");
      }) as typeof fetch,
    });
    expect(await (await app.request("/api/vlm/status")).json()).toMatchObject({ available: false });
    const res = await app.request("/api/vlm/chat", {
      method: "POST",
      body: JSON.stringify({ model: "m", messages: [] }),
      headers: { "content-type": "application/json" },
    });
    expect(res.status).toBe(503);
  });

  it("relays chat requests without streaming", async () => {
    let sent: Record<string, unknown> | null = null;
    const app = vlmRoute({
      host: "http://ollama:1",
      fetch: (async (url: string, init: RequestInit) => {
        expect(url).toBe("http://ollama:1/api/chat");
        sent = JSON.parse(init.body as string);
        return json({ message: { content: "{}" } });
      }) as unknown as typeof fetch,
    });
    const res = await app.request("/api/vlm/chat", {
      method: "POST",
      body: JSON.stringify({
        model: "m",
        messages: [{ role: "user", content: "x" }],
        stream: true,
      }),
      headers: { "content-type": "application/json" },
    });
    expect(res.status).toBe(200);
    expect(sent).toMatchObject({ model: "m", stream: false });
    const bad = await app.request("/api/vlm/chat", { method: "POST", body: "{}" });
    expect(bad.status).toBe(400);
  });
});
