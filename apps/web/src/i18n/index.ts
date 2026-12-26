import { create } from "zustand";
import { EN } from "./en";

export type Lang = "tr" | "en";

const STORAGE_KEY = "ev3d-lang";
const isLang = (v: unknown): v is Lang => v === "tr" || v === "en";

/** `?lang=en` in the address wins, then the saved choice; Turkish otherwise. */
function initialLang(): Lang {
  if (typeof window === "undefined") return "tr";
  const asked = new URLSearchParams(window.location.search).get("lang");
  if (isLang(asked)) return asked;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    return isLang(saved) ? saved : "tr";
  } catch {
    return "tr";
  }
}

/** The language of the interface. `App` follows it, so that every screen renders again. */
export const useLang = create<{ lang: Lang }>(() => ({ lang: initialLang() }));

export const getLang = () => useLang.getState().lang;

const applyToPage = (lang: Lang) => {
  if (typeof document !== "undefined") document.documentElement.lang = lang;
};
applyToPage(getLang());

export function setLang(lang: Lang) {
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Private windows: the choice lasts until the page closes.
  }
  applyToPage(lang);
  useLang.setState({ lang });
}

interface Template {
  pattern: RegExp;
  text: string;
}
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Entries with `{}`; the ones with the most fixed text are tried first. */
const TEMPLATES: Template[] = Object.entries(EN)
  .filter(([key]) => key.includes("{}"))
  .sort(([a], [b]) => b.length - a.length)
  .map(([key, text]) => ({
    pattern: new RegExp(`^${key.split("{}").map(escapeRegExp).join("(.+?)")}$`, "s"),
    text,
  }));

/** `{0}` is the first part; `{0|wall|walls}` adds the word that fits its number. */
function fill(english: string, parts: string[]): string {
  return english.replace(
    /\{(\d)(?:\|([^|}]*)\|([^}]*))?\}/g,
    (_, i: string, one?: string, many?: string) => {
      const part = parts[Number(i)]!;
      if (one !== undefined) return `${part} ${part === "1" ? one : many}`;
      const whole = toEnglish(part);
      return (
        whole ??
        part
          .split(", ")
          .map((p) => toEnglish(p) ?? p)
          .join(", ")
      );
    },
  );
}

const cache = new Map<string, string>();

/** English for a Turkish text, or null when the dictionary does not know it. */
export function toEnglish(text: string): string | null {
  const exact = Object.hasOwn(EN, text) ? EN[text] : undefined;
  if (exact !== undefined) return exact;
  // "Yatak Odası 2" → "Bedroom 2"
  const numbered = /^(.+) (\d+)$/.exec(text);
  if (numbered && Object.hasOwn(EN, numbered[1]!)) return `${EN[numbered[1]!]} ${numbered[2]}`;
  for (const { pattern, text: english } of TEMPLATES) {
    const m = pattern.exec(text);
    if (m) return fill(english, m.slice(1));
  }
  // Report lines close a phrase with a full stop of their own.
  if (text.endsWith(".")) {
    const phrase = toEnglish(text.slice(0, -1));
    if (phrase !== null) return `${phrase}.`;
  }
  return null;
}

/**
 * A text in the language of the interface. The Turkish text is the key: messages that were put
 * together elsewhere (importers, worker, API) and the names an import gives to rooms are
 * translated where they are shown. What the dictionary does not know, such as a name the user
 * typed, stays as it is.
 */
export function t(text: string): string {
  if (getLang() === "tr" || !text) return text;
  let english = cache.get(text);
  if (english === undefined) {
    english = toEnglish(text) ?? text;
    if (cache.size > 2000) cache.clear();
    cache.set(text, english);
  }
  return english;
}

/** BCP 47 tag for dates, numbers and letter case. */
export const locale = () => (getLang() === "tr" ? "tr-TR" : "en-GB");

/** Fixed decimals with the decimal sign of the language. */
export const decimal = (value: number, digits = 2) => {
  const s = value.toFixed(digits);
  return getLang() === "tr" ? s.replace(".", ",") : s;
};

/** A fraction as a whole percentage, with the sign where the language puts it. */
export const percent = (fraction: number) => {
  const n = Math.round(fraction * 100);
  return getLang() === "tr" ? `%${n}` : `${n}%`;
};
