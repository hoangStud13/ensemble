// UI language (German default, English). German strings are the keys: t("Abmelden") returns
// the English entry from src/i18n/*.ts when English is active, otherwise the German text itself.
import { useSyncExternalStore } from "react";
import { EN } from "../i18n";

export type Lang = "de" | "en";

const KEY = "ensemble:lang";
const listeners = new Set<() => void>();
let lang: Lang = typeof window !== "undefined" && localStorage.getItem(KEY) === "en" ? "en" : "de";
if (typeof document !== "undefined") document.documentElement.lang = lang;

/** German keys without an English entry, collected so the e2e tests can list them. */
const missing = new Set<string>();
if (typeof window !== "undefined") (window as unknown as { __i18nMissing: Set<string> }).__i18nMissing = missing;

export function getLang(): Lang {
  return lang;
}

export function setLang(next: Lang) {
  lang = next;
  localStorage.setItem(KEY, next);
  document.documentElement.lang = next;
  listeners.forEach((l) => l());
}

type Vars = Record<string, string | number>;

/** Translate outside React (e.g. log texts created in logic code). Placeholders: {name}. */
export function translate(de: string, vars?: Vars): string {
  return translateTo(lang, de, vars);
}

/** Translate into a given language, regardless of the active one (used by <T>). */
export function translateTo(target: Lang, de: string, vars?: Vars): string {
  let text = de;
  if (target === "en") {
    const en = EN[de];
    if (en === undefined) missing.add(de);
    else text = en;
  }
  return vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text;
}

/** Hook: re-renders on language change and returns the translate function. */
export function useT() {
  useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getLang,
  );
  return translate;
}

export function useLang(): Lang {
  useT();
  return lang;
}
