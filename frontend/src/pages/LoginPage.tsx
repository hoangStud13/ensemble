import { useState, type FormEvent } from "react";
import { T } from "../components/T";
import { LangToggle } from "../components/LangToggle";
import { ThemeToggle } from "../components/ThemeToggle";
import { useT } from "../lib/i18n";
import { navigate } from "../lib/router";
import { useStore } from "../lib/store";
import { useTheme } from "../lib/theme";

export function LoginPage() {
  const { login } = useStore();
  const t = useT();
  const ink = useTheme() === "dark" ? "white" : "black";
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  function submit(e: FormEvent) {
    e.preventDefault();
    // Mock login: real auth comes with the backend.
    const name = email.split("@")[0]!.replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    login({ name: name || t("Gast"), email });
    navigate("/projects");
  }

  return (
    <div className="login">
      <aside className="login__brand">
        <img src="/brand/stacked-white.svg" width={180} alt="ensemble" />
        <p className="login__claim">{t("Der Agent bereitet vor, der Mensch gibt frei.")}</p>
        <ul className="login__points">
          <li>{t("Second Brain für jedes Projekt")}</li>
          <li>{t("Agententeam aus PM, Frontend, Backend und QA")}</li>
          <li>{t("Live-Board, Vorschau und Freigaben für das ganze Team")}</li>
        </ul>
      </aside>

      <main className="login__main">
        <div className="login__lang">
          <ThemeToggle />
          <LangToggle />
        </div>
        <form className="login__form" onSubmit={submit}>
          <img src={`/brand/symbol-${ink}.svg`} width={40} alt="" />
          <h1>{t("Anmelden")}</h1>
          <p className="muted">{t("Willkommen zurück bei Ensemble.")}</p>

          <label className="field">
            <span>{t("E-Mail")}</span>
            <input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t("name@firma.at")} />
          </label>
          <label className="field">
            <span>{t("Passwort")}</span>
            <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>

          <button className="btn btn--primary btn--block" type="submit">
            <T k="Anmelden" />
          </button>
          <p className="muted small">{t("Demo: Jede E-Mail und jedes Passwort funktioniert.")}</p>
        </form>
      </main>
    </div>
  );
}
