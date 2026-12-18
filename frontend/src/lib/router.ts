import { useEffect, useState } from "react";

/** Minimal hash router: #/login, #/projects, #/new, #/p/<id>/<tab>, #/join/<token> */
export function useRoute(): string[] {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const onChange = () => setHash(location.hash);
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, []);
  return hash.replace(/^#\/?/, "").split("/").filter(Boolean);
}

export function navigate(path: string) {
  location.hash = path;
}

const REDIRECT_KEY = "ensemble:after-login";

/** Remembers where a logged-out user wanted to go (e.g. an invite link), for after the login. */
export function rememberRedirect(path: string): void {
  if (/^\/?(login)?$/.test(path)) return;
  sessionStorage.setItem(REDIRECT_KEY, path.startsWith("/") ? path : `/${path}`);
}

export function peekRedirect(): string | null {
  return sessionStorage.getItem(REDIRECT_KEY);
}

/** Called once the user arrived somewhere after the login. */
export function clearRedirect(): void {
  sessionStorage.removeItem(REDIRECT_KEY);
}
