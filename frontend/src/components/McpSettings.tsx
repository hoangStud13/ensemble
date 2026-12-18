// Dialog to configure one MCP connector before it is connected. Mock: nothing is sent yet.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useT } from "../lib/i18n";
import { CONNECTORS } from "../lib/roles";
import type { ConnectorId, McpConfig } from "../lib/types";
import { BrandIcon } from "./BrandIcon";
import { T } from "./T";
import "./mcp-settings.css";

/** what the scope field filters, per connector */
// labels and placeholders are German keys, translated at render time
const SCOPE: Record<ConnectorId, { label: string; placeholder: string }> = {
  gmail: { label: "Label oder Suchfilter", placeholder: "z. B. label:reservierungen" },
  slack: { label: "Kanäle", placeholder: "z. B. #bistro-wien, #dev" },
  drive: { label: "Ordner", placeholder: "z. B. Kunden/Bistro Wien" },
  github: { label: "Repository", placeholder: "z. B. team/bistro-wien" },
  jira: { label: "Projekt-Key", placeholder: "z. B. BIS" },
  calendar: { label: "Kalender", placeholder: "z. B. Projekt Bistro Wien" },
};

export const defaultMcpConfig = (): McpConfig => ({ server: "", auth: "oauth", scope: "", readOnly: true, autoSync: true });

/** result of the (mocked) connection test */
type Check = "idle" | "testing" | "ok" | "error";

interface Props {
  id: ConnectorId;
  config: McpConfig;
  onSave: (config: McpConfig) => void;
  onClose: () => void;
}

export function McpSettings({ id, config, onSave, onClose }: Props) {
  const t = useT();
  const [c, setC] = useState(config);
  const [token, setToken] = useState("");
  const [check, setCheck] = useState<Check>("idle");
  const timer = useRef<number | undefined>(undefined);
  const name = t(CONNECTORS[id].label);
  const scope = SCOPE[id];

  useEffect(() => () => window.clearTimeout(timer.current), []);

  // any change to the connection makes an earlier test result stale
  const set = (patch: Partial<McpConfig>) => {
    setC((prev) => ({ ...prev, ...patch }));
    if ("server" in patch || "auth" in patch) setCheck("idle");
  };

  function test() {
    setCheck("testing");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCheck(c.auth === "token" && !token.trim() ? "error" : "ok"), 900);
  }

  return (
    <div className="overlay" onClick={onClose}>
      <form
        className="overlay__card mcp"
        role="dialog"
        aria-label={t("{name} konfigurieren", { name })}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          onSave(c);
        }}
      >
        <header className="mcp__head">
          <BrandIcon id={id} size={36} />
          <div className="mcp__title">
            <h2>{t("{name} konfigurieren", { name })}</h2>
            <p>
              <T k="Gilt für dieses Projekt. Das Backend verbindet sich mit diesen Einstellungen." />
            </p>
          </div>
          <button type="button" className="mcp__close" onClick={onClose} aria-label={t("Schließen")} title={t("Schließen")}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </header>

        <section className="mcp__section">
          <h3 className="mcp__label">
            <T k="Verbindung" />
          </h3>

          <Row label="MCP-Server" htmlFor="mcp-server" help="Leer lassen für den mitgelieferten Server, sonst eigene URL eintragen.">
            <input
              id="mcp-server"
              className="mcp__input mcp__input--mono"
              value={c.server}
              spellCheck={false}
              placeholder={t("Standard-Server verwenden")}
              onChange={(e) => set({ server: e.target.value })}
            />
          </Row>

          <Row label="Anmeldung">
            <div className="mcp__seg" role="radiogroup" aria-label={t("Anmeldung")}>
              {(["oauth", "token"] as const).map((a) => (
                <button key={a} type="button" role="radio" aria-checked={c.auth === a} className={c.auth === a ? "is-on" : ""} onClick={() => set({ auth: a })}>
                  {a === "oauth" ? <T k="{name}-Konto" vars={{ name: CONNECTORS[id].label }} /> : <T k="API-Token" />}
                </button>
              ))}
            </div>
          </Row>

          {c.auth === "token" && (
            <Row label="Token" htmlFor="mcp-token" help="Der Token geht direkt ans Backend und wird nicht im Browser gespeichert.">
              <input
                id="mcp-token"
                className="mcp__input mcp__input--mono"
                type="password"
                autoComplete="off"
                value={token}
                placeholder={t("Token einfügen")}
                onChange={(e) => {
                  setToken(e.target.value);
                  setCheck("idle");
                }}
              />
            </Row>
          )}

          <div className={`mcp__status mcp__status--${check}`} aria-live="polite">
            <span className="mcp__dot" aria-hidden="true" />
            <span className="mcp__status-text">
              <T
                k={
                  check === "testing"
                    ? "Verbindung wird geprüft…"
                    : check === "ok"
                      ? "Verbindung steht"
                      : check === "error"
                        ? "Token fehlt"
                        : "Noch nicht getestet"
                }
              />
            </span>
            <button type="button" className="btn btn--sm mcp__test" onClick={test} disabled={check === "testing"}>
              {check === "testing" ? <span className="spinner" aria-hidden="true" /> : null}
              <T k="Verbindung testen" />
            </button>
          </div>
        </section>

        <section className="mcp__section">
          <h3 className="mcp__label">
            <T k="Zugriff" />
          </h3>

          <Row label={scope.label} htmlFor="mcp-scope">
            <input id="mcp-scope" className="mcp__input" value={c.scope} placeholder={t(scope.placeholder)} onChange={(e) => set({ scope: e.target.value })} />
          </Row>

          <Switch label="Nur lesen" help="Agenten dürfen nichts in {name} ändern" vars={{ name: CONNECTORS[id].label }} on={c.readOnly} onChange={(readOnly) => set({ readOnly })} />
          <Switch label="Automatisch aktualisieren" help="Neue Inhalte landen laufend im Second Brain" on={c.autoSync} onChange={(autoSync) => set({ autoSync })} />
        </section>

        <footer className="mcp__actions">
          <button type="button" className="btn" onClick={onClose}>
            <T k="Abbrechen" />
          </button>
          <button type="submit" className="btn btn--primary">
            <T k="Speichern" />
          </button>
        </footer>
      </form>
    </div>
  );
}

/** One settings row: label on the left, control and optional help text on the right (both German keys, shown with <T>). */
function Row({ label, htmlFor, help, children }: { label: string; htmlFor?: string; help?: string; children: ReactNode }) {
  return (
    <div className="mcp__row">
      <label className="mcp__row-label" htmlFor={htmlFor}>
        <T k={label} />
      </label>
      <div className="mcp__row-control">
        {children}
        {help && (
          <p className="mcp__help">
            <T k={help} />
          </p>
        )}
      </div>
    </div>
  );
}

/** Toggle switch row: title and help text on the left, the switch on the right. */
function Switch({ label, help, vars, on, onChange }: { label: string; help: string; vars?: Record<string, string>; on: boolean; onChange: (on: boolean) => void }) {
  const t = useT();
  return (
    <div className="mcp__switch-row">
      <div className="mcp__switch-text">
        <strong>
          <T k={label} />
        </strong>
        <p className="mcp__help">
          <T k={help} vars={vars} />
        </p>
      </div>
      <button type="button" role="switch" aria-checked={on} aria-label={t(label)} className={`mcp__switch${on ? " is-on" : ""}`} onClick={() => onChange(!on)}>
        <span className="mcp__knob" />
      </button>
    </div>
  );
}

/** Small sliders glyph for the settings button. */
export function SettingsGlyph({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.7} strokeLinecap="round" aria-hidden="true">
      <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
      <circle cx="15" cy="7" r="2" />
      <circle cx="9" cy="17" r="2" />
    </svg>
  );
}
