import { Plan, normalizePlan } from "@ev3d/plan-core";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parseProjectFile, projectFileName, toProjectFile, usedCatalogIds } from "./fileFormat";
import { createProjectRepo, memoryKv, newProjectId, type ViewState } from "./repo";
import { planThumbnail } from "./thumbnail";

const samples = join(import.meta.dirname, "../../../public/samples");
const load = (f: string) =>
  normalizePlan(Plan.parse(JSON.parse(readFileSync(join(samples, f), "utf8")))).plan;
const plain = load("daire-2-1.json");
const furnished = load("daire-2-1-esyali.json");

const view: ViewState = { mode: "orbit", position: [12, 9, 14], target: [5, 0, 4], timeOfDay: 17 };

describe("project repo", () => {
  it("creates, lists newest first, reads back and saves", async () => {
    let t = 1000;
    const repo = createProjectRepo(memoryKv(), () => t);
    const a = await repo.create(plain);
    t = 2000;
    const b = await repo.create(furnished, { view });
    expect((await repo.list()).map((m) => m.id)).toEqual([b.id, a.id]);
    expect(b.stats.furniture).toBe(50);

    const got = await repo.get(b.id);
    expect(got?.plan).toEqual(furnished);
    expect(got?.view).toEqual(view);

    t = 3000;
    const moved = structuredClone(furnished);
    moved.floors[0]!.furniture[0]!.position.x += 1;
    moved.name = "Yeni ad";
    await repo.save(b.id, { plan: moved, view: { ...view, mode: "top" }, thumbnail: "data:x" });
    const again = await repo.get(b.id);
    expect(again?.plan.floors[0]!.furniture[0]!.position.x).toBeCloseTo(
      furnished.floors[0]!.furniture[0]!.position.x + 1,
    );
    expect(again?.meta).toMatchObject({
      name: "Yeni ad",
      updatedAt: 3000,
      createdAt: 2000,
      thumbnail: "data:x",
    });
    expect(again?.view?.mode).toBe("top");
    // A save without a plan keeps the plan.
    await repo.save(b.id, { view });
    expect((await repo.get(b.id))?.plan.name).toBe("Yeni ad");
  });

  it("renames, duplicates and removes", async () => {
    const repo = createProjectRepo(memoryKv());
    const a = await repo.create(plain);
    await repo.save(a.id, { thumbnail: "data:t" });
    expect((await repo.rename(a.id, "  Daire  "))?.name).toBe("Daire");
    expect(await repo.rename(a.id, "   ")).toBeNull();
    const copy = await repo.duplicate(a.id, "Daire (kopya)");
    expect(copy?.id).not.toBe(a.id);
    expect(copy?.thumbnail).toBe("data:t");
    expect((await repo.get(copy!.id))?.plan.name).toBe("Daire (kopya)");
    await repo.remove(a.id);
    expect(await repo.get(a.id)).toBeNull();
    expect((await repo.list()).map((m) => m.id)).toEqual([copy!.id]);
  });

  it("ignores a stored plan that no longer parses", async () => {
    const kv = memoryKv();
    const repo = createProjectRepo(kv);
    const a = await repo.create(plain);
    kv.data.set(`plan:${a.id}`, { version: 99 });
    expect(await repo.get(a.id)).toBeNull();
  });

  it("tracks model keys of model plans", async () => {
    const repo = createProjectRepo(memoryKv());
    const model = structuredClone(plain);
    model.source.model = {
      key: "m1",
      fileName: "ev.glb",
      unitScale: 1,
      offset: { x: 0, y: 0, z: 0 },
      size: { x: 1, y: 1, z: 1 },
    };
    await repo.create(plain);
    const m = await repo.create(model);
    expect(await repo.modelKeys()).toEqual(["m1"]);
    await repo.save(m.id, { plan: plain });
    expect(await repo.modelKeys()).toEqual([]);
  });

  it("makes distinct ids", () => {
    const ids = new Set(Array.from({ length: 200 }, (_, i) => newProjectId(1e12 + i)));
    expect(ids.size).toBe(200);
    expect(newProjectId(0, () => 0)).toBe("p00000");
  });
});

describe(".ev3d.json", () => {
  const catalog = [
    { id: "sofa_03", name: "Üçlü kanepe", license: "CC0", source: "Poly Haven" },
    { id: "bed_double", name: "Çift kişilik yatak", license: "CC0" },
  ];

  it("round-trips a furnished plan with the catalog items it uses", () => {
    const file = toProjectFile(furnished, { view, catalog, now: new Date("2026-12-12T10:00:00Z") });
    expect(file.catalog.map((c) => c.id)).toEqual(usedCatalogIds(furnished));
    expect(file.catalog.find((c) => c.id === "sofa_03")?.name).toBe("Üçlü kanepe");
    const text = JSON.stringify(file);
    const parsed = parseProjectFile(text, new Set(usedCatalogIds(furnished)));
    expect(parsed).toMatchObject({ ok: true, missing: [] });
    if (parsed.ok) {
      expect(parsed.file.plan).toEqual(furnished);
      expect(parsed.file.view).toEqual(view);
      expect(parsed.file.savedAt).toBe("2026-12-12T10:00:00.000Z");
    }
  });

  it("lists furniture this app's catalog does not have", () => {
    const parsed = parseProjectFile(
      JSON.stringify(toProjectFile(furnished, { catalog })),
      new Set(["sofa_03"]),
    );
    expect(parsed.ok && parsed.missing.length).toBe(usedCatalogIds(furnished).length - 1);
  });

  it("rejects other files with a Turkish message", () => {
    expect(parseProjectFile("not json")).toMatchObject({
      ok: false,
      error: expect.stringContaining("JSON"),
    });
    expect(parseProjectFile(JSON.stringify(plain))).toMatchObject({
      ok: false,
      error: expect.stringContaining(".ev3d.json"),
    });
    const newer = { ...toProjectFile(plain, { catalog }), version: 2 };
    expect(parseProjectFile(JSON.stringify(newer))).toMatchObject({
      ok: false,
      error: expect.stringContaining("sürüm 2"),
    });
    const broken = toProjectFile(plain, { catalog }) as { plan: unknown };
    broken.plan = { ...plain, floors: [] };
    expect(parseProjectFile(JSON.stringify(broken))).toMatchObject({
      ok: false,
      error: expect.stringContaining("plan.floors"),
    });
  });

  it("requires the model of a model plan", () => {
    const model = structuredClone(plain);
    model.source.model = {
      key: "m1",
      fileName: "ev.glb",
      unitScale: 1,
      offset: { x: 0, y: 0, z: 0 },
      size: { x: 1, y: 1, z: 1 },
    };
    expect(parseProjectFile(JSON.stringify(toProjectFile(model, { catalog })))).toMatchObject({
      ok: false,
    });
    const withModel = toProjectFile(model, { catalog, model: { key: "m1", base64: "Z2xURg==" } });
    expect(parseProjectFile(JSON.stringify(withModel)).ok).toBe(true);
  });

  it("makes safe file names", () => {
    expect(projectFileName("2+1 Daire Şişli")).toBe("21-daire-sisli.ev3d.json");
    expect(projectFileName("Çağ'ın evi / üst kat", ".glb")).toBe("cagin-evi-ust-kat.glb");
    expect(projectFileName("???")).toBe("ev.ev3d.json");
  });
});

describe("plan thumbnail", () => {
  it("draws every wall and room in an SVG data URL", () => {
    const url = planThumbnail(plain);
    expect(url.startsWith("data:image/svg+xml,")).toBe(true);
    const svg = decodeURIComponent(url.slice("data:image/svg+xml,".length));
    expect(svg.match(/<line /g)?.length).toBe(plain.floors[0]!.walls.length);
    expect(svg.match(/<polygon /g)?.length).toBe(plain.floors[0]!.rooms.length);
  });
});
