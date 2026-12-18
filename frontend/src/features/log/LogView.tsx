import { useState } from "react";
import { Icon } from "../../components/Icon";
import type { IconName } from "../../components/icons";
import type { LogEntry } from "../../lib/types";
import type { TabProps } from "../../pages/WorkspacePage";
import "./log.css";

type Kind = LogEntry["kind"];

const KINDS: Record<Kind, { label: string; icon: IconName }> = {
  freigabe: { label: "Freigaben", icon: "check_circle" },
  antwort: { label: "Antworten", icon: "comment_bank" },
  zuweisung: { label: "Zuweisungen", icon: "join" },
  agent: { label: "Agenten", icon: "automation" },
};

const KIND_ORDER = Object.keys(KINDS) as Kind[];

/** Unknown kinds (e.g. from a newer server) fall back to the agent category instead of breaking the view. */
const kindOf = (k: string): Kind => (Object.prototype.hasOwnProperty.call(KINDS, k) ? (k as Kind) : "agent");

const stamp = (at: number) =>
  new Date(at).toLocaleString("de-AT", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

export function LogView({ project }: TabProps) {
  const [filter, setFilter] = useState<Kind | "all">("all");

  // The log is written by the server only; this view just reads it.
  const who = (id: string) => project.agents.find((a) => a.id === id)?.name ?? (id === "team" ? "Team" : id);
  const entries = [...project.log].sort((a, b) => b.at - a.at);
  const visible = filter === "all" ? entries : entries.filter((e) => kindOf(e.kind) === filter);
  const count = (k: Kind) => entries.filter((e) => kindOf(e.kind) === k).length;

  function exportMarkdown() {
    const lines = [
      `# Protokoll · ${project.name}`,
      "",
      `Exportiert am ${stamp(Date.now())}`,
      "",
      "| Zeitpunkt | Art | Wer | Was |",
      "|---|---|---|---|",
      ...entries.map((e) => `| ${stamp(e.at)} | ${KINDS[kindOf(e.kind)].label} | ${e.who} | ${e.text.replace(/\|/g, "\\|")} |`),
      "",
    ];
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/markdown" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `protokoll-${project.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="log">
      <header className="log__header">
        <div>
          <h2>Protokoll</h2>
          <p className="small muted">Wer hat was wann freigegeben, beantwortet oder zugewiesen.</p>
        </div>
        <button className="btn" onClick={exportMarkdown} disabled={entries.length === 0}>
          <Icon name="arrow_upload_progress" size={16} /> Als Markdown exportieren
        </button>
      </header>

      <div className="log__stats">
        <div className="log__stat">
          <strong>{entries.length}</strong>
          <span className="small muted">Einträge</span>
        </div>
        {KIND_ORDER.map((k) => (
          <div key={k} className={`log__stat log__stat--${k}`}>
            <strong>{count(k)}</strong>
            <span className="small muted">{KINDS[k].label}</span>
          </div>
        ))}
      </div>

      <div className="log__chips">
        <button className={`log__chip${filter === "all" ? " log__chip--active" : ""}`} onClick={() => setFilter("all")}>
          Alle
        </button>
        {KIND_ORDER.map((k) => (
          <button key={k} className={`log__chip${filter === k ? " log__chip--active" : ""}`} onClick={() => setFilter(k)}>
            <Icon name={KINDS[k].icon} size={14} /> {KINDS[k].label}
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="muted log__empty">Keine Einträge in dieser Kategorie.</p>
      ) : (
        <ol className="log__timeline">
          {visible.map((e) => (
            <li key={e.id} className={`log__entry log__entry--${kindOf(e.kind)}`}>
              <span className="log__icon">
                <Icon name={KINDS[kindOf(e.kind)].icon} size={16} />
              </span>
              <div className="log__body">
                <div>
                  <strong>{e.who}</strong>
                  {e.from && e.to && (
                    <span className="small muted">
                      {" "}
                      {who(e.from)} → {who(e.to)}
                    </span>
                  )}{" "}
                  {e.text}
                </div>
                <div className="small muted">
                  <time dateTime={new Date(e.at).toISOString()}>{stamp(e.at)}</time> · {KINDS[kindOf(e.kind)].label}
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
