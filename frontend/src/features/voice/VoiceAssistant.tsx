import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { TabProps } from "../../pages/WorkspacePage";
import { execute, lookup } from "./commands";
import { startSession } from "./session";
import "./voice.css";

function Microphone() {
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <rect x="9" y="2" width="6" height="13" rx="3" />
    <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3" />
  </svg>;
}

export function VoiceAssistant({ project, me, update }: TabProps) {
  const [selection, select] = useState("");
  const [status, setStatus] = useState("");
  const [summary, setSummary] = useState("");
  const [error, setError] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState("");
  const [play, setPlay] = useState<() => Promise<void>>();
  const stop = useRef<() => void>(undefined);
  const current = useRef({ project, me, selection, update });
  current.current = { project, me, selection, update };

  function end() {
    stop.current?.();
    stop.current = undefined;
    setStatus("");
    setPlay(undefined);
    setError("");
    setNeedsCode(false);
  }

  useEffect(() => {
    window.addEventListener("pagehide", end);
    return () => {
      window.removeEventListener("pagehide", end);
      stop.current?.();
    };
  }, []);

  useEffect(() => {
    if (!summary || status) return;
    const id = setTimeout(() => setSummary(""), 6000);
    return () => clearTimeout(id);
  }, [status, summary]);

  function handle(input: Record<string, unknown>) {
    const { project: p, me: user, selection: selected, update: commit } = current.current;
    if (input.action === "context") {
      return { terms: [p.name, ...p.agents.map(a => a.name), ...p.tickets.map(t => t.key)]
        .filter(Boolean).slice(0, 40).map(s => s.slice(0, 60)) };
    }
    if (input.action === "lookup") return lookup(p, user, selected, input.query);

    // Resolve every call against the latest committed project, including consecutive tool calls.
    try {
      const change = execute(p, user, input);
      flushSync(() => {
        if (change.next !== p) commit(latest => latest === p ? change.next : latest);
      });
      if (current.current.project !== change.next) {
        throw new Error("The board changed. Look up the ticket again before retrying.");
      }
      flushSync(() => {
        setSummary(change.summary);
        if (change.ticketId) select(change.ticketId);
      });
      return change.result;
    } catch (e) {
      setSummary("Keine Änderung · Bitte Ticket oder Ziel präzisieren.");
      throw e;
    }
  }

  function start() {
    if (stop.current) return;
    setStatus("Sitzung wird vorbereitet …");
    setError("");
    setSummary("");
    setPlay(undefined);
    setNeedsCode(false);
    stop.current = startSession({
      code, handle, status: setStatus, blocked: (playAudio) => setPlay(() => playAudio),
      failed: (message, ask) => {
        stop.current = undefined;
        setStatus("");
        setError(message);
        setNeedsCode(!!ask);
        setPlay(undefined);
      },
    });
  }

  return <div className="voice">
    <button className="btn btn--sm voice-trigger" onClick={status ? end : start}
      aria-pressed={!!status} title={status ? "Mikrofon und Sprachsitzung beenden" :
      "Englisch · Mikrofon und Board-Kontext an LiveKit und Mazed · Änderungen werden direkt ausgeführt"}>
      <Microphone />{status ? "Beenden" : "Mit PM sprechen"}
    </button>
    {(status || error || summary) && <section className="voice-panel" aria-label="Sprachsteuerung">
      <header>
        <span className="voice-light" data-active={!!status} />
        <strong role="status">{status || (error ? "Verbindung nicht möglich" : "Sprachbefehl")}</strong>
        <button className="btn btn--ghost btn--sm" aria-label="Sprachsteuerung schließen"
          onClick={() => {end();setSummary("");}}>✕</button>
      </header>
      {status && <>
        <small>Mazed · EN · Änderungen werden sofort gespeichert.</small>
        <label className="field">Aktuelles Ticket
          <select value={selection} onChange={e => select(e.target.value)}>
            <option value="">Kein Ticket ausgewählt</option>
            {project.tickets.map(t => <option key={t.id} value={t.id}>{t.key} · {t.title}</option>)}
          </select>
        </label>
      </>}
      {summary && <p className="voice-result" role="status">{summary}</p>}
      {error && <p role="alert">{error}</p>}
      {needsCode && <form onSubmit={e => {e.preventDefault(); start();}}>
        <label className="field">Zugangscode
          <input type="password" autoComplete="off" value={code} onChange={e => setCode(e.target.value)} />
        </label>
        <button className="btn btn--primary btn--sm">Verbinden</button>
      </form>}
      {play && <button className="btn btn--sm" onClick={() => void play().then(() => setPlay(undefined))
        .catch(() => setError("Audiowiedergabe im Browser blockiert."))}>Ton aktivieren</button>}
      {status && !summary && <p>{selection ? "“Assign this ticket to the frontend agent.”" :
        "“Create a high-priority ticket to fix the mobile menu and assign it to frontend.”"}</p>}
    </section>}
  </div>;
}
