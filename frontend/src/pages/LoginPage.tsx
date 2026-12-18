import { useState, type FormEvent } from "react";
import { PersonAvatar } from "../components/AgentAvatar";
import { AvatarDialog } from "../components/AvatarDialog";
import { LangToggle } from "../components/LangToggle";
import { seedOf } from "../components/sprites/Character";
import { T } from "../components/T";
import { ThemeToggle } from "../components/ThemeToggle";
import { errorMessage } from "../lib/api";
import { useT } from "../lib/i18n";
import { peekRedirect } from "../lib/router";
import { useStore } from "../lib/store";
import { useTheme } from "../lib/theme";

const MIN_PASSWORD = 8;

/** Login and registration. After success the router sends the user back to where they wanted to go. */
export function LoginPage({ mode }: { mode: "login" | "register" }) {
  const { login, register, updateUser } = useStore();
  const t = useT();
  const ink = useTheme() === "dark" ? "white" : "black";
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
      setError(t("Das Passwort braucht mindestens {n} Zeichen.", { n: MIN_PASSWORD }));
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
          <h1>{isRegister ? t("Konto anlegen") : t("Anmelden")}</h1>
          <p className="muted">
            {invited
              ? t("Du wurdest zu einem Projekt eingeladen. Melde dich an, um beizutreten.")
              : isRegister
                ? t("Lege dein Konto an und arbeite mit deinem Team und den Agenten.")
                : t("Willkommen zurück bei Ensemble.")}
          </p>

          {isRegister && (
            <div className="login__avatar">
              <button type="button" className="login__avatar-btn" onClick={() => setPicking(true)} title={t("Avatar wählen")}>
                <PersonAvatar name={name || t("Du")} seed={seed} size={52} />
              </button>
              <label className="field login__grow">
                <span>{t("Name")}</span>
                <input
                  required
                  autoFocus
                  maxLength={40}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t("Vorname Nachname")}
                />
              </label>
            </div>
          )}
          <label className="field">
            <span>{t("E-Mail")}</span>
            <input
              type="email"
              required
              autoFocus={!isRegister}
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder={t("name@firma.at")}
            />
          </label>
          <label className="field">
            <span>{isRegister ? t("Passwort (mind. {n} Zeichen)", { n: MIN_PASSWORD }) : t("Passwort")}</span>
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
            <T k={busy ? "Bitte warten …" : isRegister ? "Konto anlegen" : "Anmelden"} />
          </button>
          <p className="muted small">
            {isRegister ? (
              <>
                {t("Schon ein Konto?")} <a href="#/login">{t("Anmelden")}</a>
              </>
            ) : (
              <>
                {t("Neu bei Ensemble?")} <a href="#/login/register">{t("Konto anlegen")}</a>
              </>
            )}
          </p>
        </form>
      </main>

      {picking && (
        <AvatarDialog
          title={t("Avatar wählen")}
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
