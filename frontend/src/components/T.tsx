// Language-stable text: renders the German and the English version on top of each other and shows
// only the active one, so a button, tab or badge keeps the same size when the language changes.
// Use it for labels in controls and fixed layouts; plain t() is fine for running text.
import { translateTo, useLang } from "../lib/i18n";

export function T({ k, vars }: { k: string; vars?: Record<string, string | number> }) {
  const lang = useLang();
  return (
    <span className="t-stable">
      <span data-on={lang === "de" || undefined} aria-hidden={lang !== "de" || undefined}>
        {translateTo("de", k, vars)}
      </span>
      <span data-on={lang === "en" || undefined} aria-hidden={lang !== "en" || undefined}>
        {translateTo("en", k, vars)}
      </span>
    </span>
  );
}
