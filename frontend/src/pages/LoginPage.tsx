import { useState, type FormEvent } from "react";
import { navigate } from "../lib/router";
import { useStore } from "../lib/store";

export function LoginPage() {
  const { login } = useStore();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");

  function submit(e: FormEvent) {
    e.preventDefault();
    // Mock login: real auth comes with the backend.
    const name = email.split("@")[0]!.replace(/[._-]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    login({ name: name || "Gast", email });
    navigate("/projects");
  }

  return (
    <div className="login">
      <aside className="login__brand">
        <img src="/brand/stacked-white.svg" width={180} alt="ensemble" />
        <p className="login__claim">Der Agent bereitet vor, der Mensch gibt frei.</p>
        <ul className="login__points">
          <li>Second Brain für jedes Projekt</li>
          <li>Agententeam aus PM, Frontend, Backend und QA</li>
          <li>Live-Board, Vorschau und Freigaben für das ganze Team</li>
        </ul>
      </aside>

      <main className="login__main">
        <form className="login__form" onSubmit={submit}>
          <img src="/brand/symbol-black.svg" width={40} alt="" />
          <h1>Anmelden</h1>
          <p className="muted">Willkommen zurück bei Ensemble.</p>

          <label className="field">
            <span>E-Mail</span>
            <input type="email" required autoFocus value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@firma.at" />
          </label>
          <label className="field">
            <span>Passwort</span>
            <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          </label>

          <button className="btn btn--primary btn--block" type="submit">
            Anmelden
          </button>
          <p className="muted small">Demo: Jede E-Mail und jedes Passwort funktioniert.</p>
        </form>
      </main>
    </div>
  );
}
