import { useEffect, useRef, useState } from "react";
import { T } from "../../components/T";
import { useBuild } from "../../lib/build";
import { useT } from "../../lib/i18n";
import type { Project } from "../../lib/types";
import { BoardRefusal, execute, lookup, type BoardActions } from "./commands";
import { startSession } from "./session";
import "./voice.css";

function Microphone() {
  return <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
    <rect x="9" y="2" width="6" height="13" rx="3" />
    <path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3" />
  </svg>;
}

export function VoiceAssistant({ project, me }: { project: Project; me: string }) {
  const t = useT();
  const build = useBuild();
  const [selection, select] = useState("");
  const [status, setStatus] = useState("");
  const [summary, setSummary] = useState("");
  const [error, setError] = useState("");
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState("");
  const [play, setPlay] = useState<() => Promise<void>>();
  const stop = useRef<() => void>(undefined);
  const current = useRef({ project, me, selection, build });
  current.current = { project, me, selection, build };
  // Changes run one after another, each against the board the previous one left behind.
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  // Resolved after the next render: an accepted change (or its error) is in `current` from then on.
  const rendered = useRef<(() => void)[]>([]);
  useEffect(() => {
    for (const done of rendered.current.splice(0)) done();
  });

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

  const nextRender = () => new Promise<void>(resolve => {
    rendered.current.push(resolve);
    setTimeout(resolve, 1000);
  });

  /** Runs a server action; null when the server took it, otherwise the server's message. */
  async function call(run: () => Promise<boolean>) {
    const ok = await run();
    await nextRender();
    return ok ? null : current.current.build.actionError ?? "";
  }

  const actions: BoardActions = {
    createTicket: input => call(() => current.current.build.createTicket(input)),
    updateTicket: (id, patch) => call(() => current.current.build.updateTicket(id, patch)),
    latest: () => current.current.project,
  };

  async function change(input: Record<string, unknown>) {
    const { project: p, me: user, build: b } = current.current;
    try {
      const phase = b.state?.phase;
      if (phase === "planning" || phase === "building") {
        throw new BoardRefusal("Tickets are locked while the team is planning or building. Try again when the agents are done.",
          t("Das Team arbeitet gerade. Tickets lassen sich erst danach ändern."));
      }
      const done = await execute(p, user, input, actions);
      setSummary(done.summary);
      if (done.ticketId) select(done.ticketId);
      return done.result;
    } catch (e) {
      setSummary(e instanceof BoardRefusal && e.reason
        ? t("Keine Änderung · {reason}", { reason: e.reason })
        : t("Keine Änderung · Bitte Ticket oder Ziel präzisieren."));
      throw e;
    }
  }

  function handle(input: Record<string, unknown>): object | Promise<object> {
    const { project: p, me: user, selection: selected } = current.current;
    if (input.action === "context") {
      return { terms: [p.name, ...p.agents.map(a => a.name), ...p.tickets.map(t => t.key)]
        .filter(Boolean).slice(0, 40).map(s => s.slice(0, 60)) };
    }
    if (input.action === "lookup") return lookup(p, user, selected, input.query);
    const run = queue.current.then(() => change(input));
    queue.current = run.catch(() => undefined);
    return run;
  }

  function start() {
    if (stop.current) return;
    setStatus(t("Sitzung wird vorbereitet …"));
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
      aria-pressed={!!status} title={status ? t("Mikrofon und Sprachsitzung beenden") :
      t("Englisch · Mikrofon und Board-Kontext an LiveKit und Mazed · Änderungen werden direkt ausgeführt")}>
      <Microphone />{status ? <T k="Beenden" /> : <T k="Mit PM sprechen" />}
    </button>
    {(status || error || summary) && <section className="voice-panel" aria-label={t("Sprachsteuerung")}>
      <header>
        <span className="voice-light" data-active={!!status} />
        <strong role="status">{status || (error ? t("Verbindung nicht möglich") : t("Sprachbefehl"))}</strong>
        <button className="btn btn--ghost btn--sm" aria-label={t("Sprachsteuerung schließen")}
          onClick={() => {end();setSummary("");}}>✕</button>
      </header>
      {status && <>
        <small>{t("Mazed · EN · Änderungen werden sofort gespeichert.")}</small>
        <label className="field">{t("Aktuelles Ticket")}
          <select value={selection} onChange={e => select(e.target.value)}>
            <option value="">{t("Kein Ticket ausgewählt")}</option>
            {project.tickets.map(x => <option key={x.id} value={x.id}>{x.key} · {x.title}</option>)}
          </select>
        </label>
      </>}
      {summary && <p className="voice-result" role="status">{summary}</p>}
      {error && <p role="alert">{error}</p>}
      {needsCode && <form onSubmit={e => {e.preventDefault(); start();}}>
        <label className="field">{t("Zugangscode")}
          <input type="password" autoComplete="off" value={code} onChange={e => setCode(e.target.value)} />
        </label>
        <button className="btn btn--primary btn--sm"><T k="Verbinden" /></button>
      </form>}
      {play && <button className="btn btn--sm" onClick={() => void play().then(() => setPlay(undefined))
        .catch(() => setError(t("Audiowiedergabe im Browser blockiert.")))}><T k="Ton aktivieren" /></button>}
      {status && !summary && <p>{selection ? "“Assign this ticket to the frontend agent.”" :
        "“Create a high-priority ticket to fix the mobile menu and assign it to frontend.”"}</p>}
    </section>}
  </div>;
}
