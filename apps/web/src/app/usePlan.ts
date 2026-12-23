import { normalizePlan, Plan } from "@ev3d/plan-core";
import { useEffect, useState } from "react";

export const SAMPLES: Record<string, string> = {
  "2+1": "/samples/daire-2-1.json",
  /** Same flat with 50 catalog items (Faz 6 performance scene). */
  "2+1-esyali": "/samples/daire-2-1-esyali.json",
};

/** `?sample=2+1` (a literal "+" in a query string arrives as a space). Defaults to 2+1. */
export function sampleFromUrl(search: string): string {
  return sampleUrl(new URLSearchParams(search).get("sample") ?? "2+1");
}

export const sampleUrl = (id: string): string => SAMPLES[id.replace(" ", "+")] ?? SAMPLES["2+1"]!;

type State =
  | { status: "loading" }
  | { status: "ready"; plan: Plan; warnings: string[] }
  | { status: "error"; message: string };

export function usePlan(url: string): State {
  const [state, setState] = useState<State>({ status: "loading" });
  useEffect(() => {
    let cancelled = false;
    fetch(url)
      .then((res) => {
        if (!res.ok) throw new Error(`Plan yüklenemedi (${res.status})`);
        return res.json();
      })
      .then((json: unknown) => {
        const { plan, warnings } = normalizePlan(Plan.parse(json));
        if (!cancelled) setState({ status: "ready", plan, warnings });
      })
      .catch((err: unknown) => {
        if (!cancelled) setState({ status: "error", message: String(err) });
      });
    return () => {
      cancelled = true;
    };
  }, [url]);
  return state;
}
