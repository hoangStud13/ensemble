// Like <T> (components/T.tsx), for texts that are already known in both languages, e.g. generated page titles.
import { useLang } from "../../lib/i18n";

export function Both({ de, en }: { de: string; en: string }) {
  const lang = useLang();
  if (de === en) return <>{de}</>;
  return (
    <span className="t-stable">
      <span data-on={lang === "de" || undefined} aria-hidden={lang !== "de" || undefined}>{de}</span>
      <span data-on={lang === "en" || undefined} aria-hidden={lang !== "en" || undefined}>{en}</span>
    </span>
  );
}
