// Light/dark theme: sets data-theme on <html>; colors come from the CSS tokens in styles/global.css.
import { useSyncExternalStore } from "react";

export type Theme = "light" | "dark";

const KEY = "ensemble:theme";
const listeners = new Set<() => void>();
const stored = localStorage.getItem(KEY);
let theme: Theme = stored === "dark" || stored === "light" ? stored : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
document.documentElement.dataset.theme = theme;

export function setTheme(next: Theme) {
  theme = next;
  localStorage.setItem(KEY, next);
  document.documentElement.dataset.theme = next;
  listeners.forEach((l) => l());
}

export function useTheme(): Theme {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => theme,
  );
}
