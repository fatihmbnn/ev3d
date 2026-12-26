import { Button } from "@/components/ui/button";
import { setLang, useLang } from ".";

/** Switches the interface between Turkish and English; it names the language it switches to. */
export function LangSwitch() {
  const lang = useLang((s) => s.lang);
  const next = lang === "tr" ? "en" : "tr";
  const label = next === "en" ? "Switch to English" : "Türkçeye geç";
  return (
    <Button
      size="sm"
      variant="ghost"
      lang={next}
      aria-label={label}
      title={label}
      onClick={() => setLang(next)}
      data-testid="lang-switch"
    >
      {next.toUpperCase()}
    </Button>
  );
}
