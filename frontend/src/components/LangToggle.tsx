import { setLang, useLang, useT } from "../lib/i18n";

/** DE/EN switch, shown in the top bar and on the login page. */
export function LangToggle() {
  const lang = useLang();
  const t = useT();
  return (
    <div className="lang-toggle" role="group" aria-label={t("Sprache")}>
      {(["de", "en"] as const).map((l) => (
        <button key={l} type="button" aria-pressed={lang === l} className={lang === l ? "is-on" : ""} onClick={() => setLang(l)}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
