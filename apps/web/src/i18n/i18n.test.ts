import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { afterEach, describe, expect, it } from "vitest";
import { EN } from "./en";
import { decimal, percent, setLang, t, toEnglish } from ".";

const REPO = join(import.meta.dirname, "../../../..");
const SOURCES = [
  "apps/web/src",
  "apps/api/src",
  "packages/importers/src",
  "packages/plan-core/src",
].map((d) => join(REPO, d));

const TURKISH = /[çğışöüÇĞİŞÖÜ]/;
/** Turkish texts nobody reads on the screen: logs, prompts, patterns of the text recognition. */
const NOT_SHOWN = [
  /i18n[\\/]/,
  /ocr[\\/](parse|textLayer|tesseract)/,
  /[\\/]vlm\.ts$/,
  /main\.tsx$/,
  /\.test\.tsx?$/,
];

function* files(dir: string): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) yield* files(path);
    else if (/\.tsx?$/.test(e.name) && !NOT_SHOWN.some((r) => r.test(path))) yield path;
  }
}

/** Every Turkish text in a file; the changing parts of a template become `{}`. */
function turkishTexts(path: string): string[] {
  const sf = ts.createSourceFile(
    path,
    readFileSync(path, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const out: string[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isCallExpression(n) && /^console\./.test(n.expression.getText())) return;
    if (ts.isJsxText(n)) out.push(n.text.trim());
    else if (ts.isStringLiteralLike(n)) out.push(n.text);
    else if (ts.isTemplateExpression(n))
      out.push(n.head.text + n.templateSpans.map((s) => `{}${s.literal.text}`).join(""));
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out.filter((s) => TURKISH.test(s));
}

afterEach(() => setLang("tr"));

describe("dictionary", () => {
  it("has English for every Turkish text in the code", () => {
    const missing = SOURCES.flatMap((d) => [...files(d)]).flatMap((f) =>
      turkishTexts(f)
        .filter((s) => toEnglish(s) === null)
        .map((s) => `${f.slice(REPO.length + 1)}: ${s}`),
    );
    expect(missing).toEqual([]);
    // It parses the whole code base, which takes a while on a busy machine.
  }, 30_000);

  it("has English for the catalog and the sample plans", () => {
    const read = (p: string) => JSON.parse(readFileSync(join(REPO, "apps/web/public", p), "utf8"));
    const catalog = read("assets/catalog.json") as {
      categories: Record<string, string>;
      materials: Record<string, { name: string }>;
      items: { name: string; tags: string[] }[];
    };
    const names = [
      ...Object.values(catalog.categories),
      ...Object.values(catalog.materials).map((m) => m.name),
      ...catalog.items.flatMap((i) => [i.name, ...i.tags.filter((x) => !/^(tv|wc)$/.test(x))]),
    ];
    for (const f of readdirSync(join(REPO, "apps/web/public/samples")))
      for (const m of JSON.stringify(read(`samples/${f}`)).matchAll(/"name":"([^"]+)"/g))
        names.push(m[1]!);
    expect(names.filter((n) => toEnglish(n) === null)).toEqual([]);
  });

  it("uses only parts that the Turkish text has", () => {
    for (const [key, text] of Object.entries(EN)) {
      const parts = key.split("{}").length - 1;
      const used = [...text.matchAll(/\{(\d)/g)].map((m) => Number(m[1]));
      expect(new Set(used), key).toEqual(new Set(Array.from({ length: parts }, (_, i) => i)));
      expect(text, key).not.toMatch(/[ğışĞİŞ]/);
    }
  });
});

describe("t", () => {
  it("leaves Turkish as it is", () => {
    expect(t("Kaydet")).toBe("Kaydet");
    expect(decimal(2.5)).toBe("2,50");
    expect(percent(0.456)).toBe("%46");
  });

  it("translates texts, names with a number and messages put together elsewhere", () => {
    setLang("en");
    expect(t("Kaydet")).toBe("Save");
    expect(t("Yatak Odası 2")).toBe("Bedroom 2");
    expect(t("Oda 3")).toBe("Room 3");
    expect(t("Örnek 2+1 Daire (kopya)")).toBe("Sample two-bedroom flat (copy)");
    expect(t("Zemin kat: 1 oda kapanmıyor (Salon).")).toBe(
      "Ground floor: 1 room is not closed (Living room).",
    );
    expect(t("Zemin kat: 2 oda kapanmıyor (Salon, Oda 4).")).toBe(
      "Ground floor: 2 rooms are not closed (Living room, Room 4).",
    );
    expect(t("12 duvar, 1 kapı/pencere, 6 oda bulundu (3.4 sn).")).toBe(
      "Found 12 walls, 1 door or window, 6 rooms (3.4 s).",
    );
    expect(t("Ölçek oda alanlarından: 52.1 piksel/m.")).toBe(
      "Scale from room areas: 52.1 pixels/m.",
    );
    expect(t("Ölçek dosyadaki birimden (cm).")).toBe("Scale from the unit in the file (cm).");
    expect(t("İçe aktarma başarısız: Dosya bir DWG değil.")).toBe(
      "The import failed: The file is not a DWG.",
    );
    expect(decimal(2.5)).toBe("2.50");
    expect(percent(0.456)).toBe("46%");
  });

  it("keeps names the user typed", () => {
    setLang("en");
    expect(t("Ayşe'nin evi")).toBe("Ayşe'nin evi");
    expect(t("toString")).toBe("toString");
  });
});
