import { useState, type FormEvent } from "react";
import { PersonAvatar } from "../components/AgentAvatar";
import { AvatarDialog } from "../components/AvatarDialog";
import { seedOf } from "../components/sprites/Character";
import { errorMessage } from "../lib/api";
import { peekRedirect } from "../lib/router";
import { useStore } from "../lib/store";

const MIN_PASSWORD = 8;

/** Login and registration. After success the router sends the user back to where they wanted to go. */
export function LoginPage({ mode }: { mode: "login" | "register" }) {
  const { login, register, updateUser } = useStore();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [avatar, setAvatar] = useState<number | null>(null);
  const [picking, setPicking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isRegister = mode === "register";
  const invited = peekRedirect()?.startsWith("/join/") ?? false;
  const seed = avatar ?? seedOf(name.trim() || "ensemble");

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (isRegister && password.length < MIN_PASSWORD) {
      setError(`Das Passwort braucht mindestens ${MIN_PASSWORD} Zeichen.`);
      return;
    }
    setBusy(true);
    try {
      if (isRegister) {
        await register({ name: name.trim(), email: email.trim(), password });
        // The profile picture is not part of the registration; set it right after.
        if (avatar !== null) await updateUser({ avatar }).catch(() => undefined);
      } else {
        await login({ email: email.trim(), password });
      }
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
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
          <h1>{isRegister ? "Konto anlegen" : "Anmelden"}</h1>
          <p className="muted">
            {invited
              ? "Du wurdest zu einem Projekt eingeladen. Melde dich an, um beizutreten."
              : isRegister
                ? "Lege dein Konto an und arbeite mit deinem Team und den Agenten."
                : "Willkommen zurück bei Ensemble."}
          </p>

          {isRegister && (
            <div className="login__avatar">
              <button type="button" className="login__avatar-btn" onClick={() => setPicking(true)} title="Avatar wählen">
                <PersonAvatar name={name || "Du"} seed={seed} size={52} />
              </button>
              <label className="field login__grow">
                <span>Name</span>
                <input required autoFocus maxLength={40} value={name} onChange={(e) => setName(e.target.value)} placeholder="Vorname Nachname" />
              </label>
            </div>
          )}
          <label className="field">
            <span>E-Mail</span>
            <input
              type="email"
              required
              autoFocus={!isRegister}
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@firma.at"
            />
          </label>
          <label className="field">
            <span>Passwort{isRegister ? ` (mind. ${MIN_PASSWORD} Zeichen)` : ""}</span>
            <input
              type="password"
              required
              minLength={isRegister ? MIN_PASSWORD : undefined}
              autoComplete={isRegister ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>

          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}

          <button className="btn btn--primary btn--block" type="submit" disabled={busy}>
            {busy ? "Bitte warten …" : isRegister ? "Konto anlegen" : "Anmelden"}
          </button>
          <p className="muted small">
            {isRegister ? (
              <>
                Schon ein Konto? <a href="#/login">Anmelden</a>
              </>
            ) : (
              <>
                Neu bei Ensemble? <a href="#/login/register">Konto anlegen</a>
              </>
            )}
          </p>
        </form>
      </main>

      {picking && (
        <AvatarDialog
          title="Avatar wählen"
          seed={seed}
          onSave={(picked) => {
            setAvatar(picked);
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  );
}
