import { useState } from "react";
import { PersonAvatar } from "../../components/AgentAvatar";
import { Icon } from "../../components/Icon";
import { seedOf } from "../../components/sprites/Character";
import { T } from "../../components/T";
import type { IconName } from "../../components/icons";
import { getLang, translate, useT } from "../../lib/i18n";
import { useTeam } from "../../lib/team";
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
  new Date(at).toLocaleString(getLang() === "en" ? "en-GB" : "de-AT", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });

export function LogView({ project }: TabProps) {
  const [filter, setFilter] = useState<Kind | "all">("all");
  const [person, setPerson] = useState<string | null>(null);
  const t = useT();
  const team = useTeam();
  const kindLabel = (k: Kind) => t(KINDS[k].label);

  // The log is written by the server only; this view just reads it.
  const who = (id: string) => project.agents.find((a) => a.id === id)?.name ?? (id === "team" ? t("Team") : id);
  const entries = [...project.log].sort((a, b) => b.at - a.at);
  const visible = entries.filter((e) => (filter === "all" || kindOf(e.kind) === filter) && (!person || e.who === person));

  // People to filter by: the team plus every other human who appears in the log (not the agents).
  const agentNames = new Set(project.agents.map((a) => a.name));
  const people = team.map((m) => ({ name: m.name, seed: m.seed, online: m.online, color: m.color }));
  for (const e of entries)
    if (!agentNames.has(e.who) && !people.some((p) => p.name === e.who))
      people.push({ name: e.who, seed: seedOf(e.who), online: false, color: "" });
  const seedOfWho = (who: string) => people.find((p) => p.name === who)?.seed;
  const count = (k: Kind) => entries.filter((e) => kindOf(e.kind) === k).length;

  function exportMarkdown() {
    const lines = [
      `# ${translate("Protokoll: {name}", { name: project.name })}`,
      "",
      translate("Exportiert am {time}", { time: stamp(Date.now()) }),
      "",
      `| ${translate("Zeitpunkt")} | ${translate("Art")} | ${translate("Wer")} | ${translate("Was")} |`,
      "|---|---|---|---|",
      ...entries.map((e) => `| ${stamp(e.at)} | ${kindLabel(kindOf(e.kind))} | ${e.who} | ${e.text.replace(/\|/g, "\\|")} |`),
      "",
    ];
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/markdown" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${translate("protokoll")}-${project.id}.md`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="log">
      <header className="log__header">
        <div>
          <h2>{t("Protokoll")}</h2>
          <p className="small muted">{t("Wer hat was wann freigegeben, beantwortet oder zugewiesen.")}</p>
        </div>
        <button className="btn" onClick={exportMarkdown} disabled={entries.length === 0}>
          <Icon name="arrow_upload_progress" size={16} /> <T k="Als Markdown exportieren" />
        </button>
      </header>

      <div className="log__stats">
        <div className="log__stat">
          <strong>{entries.length}</strong>
          <span className="small muted">
            <T k="Einträge" />
          </span>
        </div>
        {KIND_ORDER.map((k) => (
          <div key={k} className={`log__stat log__stat--${k}`}>
            <strong>{count(k)}</strong>
            <span className="small muted">
              <T k={KINDS[k].label} />
            </span>
          </div>
        ))}
      </div>

      <div className="log__chips">
        <button className={`log__chip${filter === "all" ? " log__chip--active" : ""}`} onClick={() => setFilter("all")}>
          <T k="Alle" />
        </button>
        {KIND_ORDER.map((k) => (
          <button key={k} className={`log__chip${filter === k ? " log__chip--active" : ""}`} onClick={() => setFilter(k)}>
            <Icon name={KINDS[k].icon} size={14} /> <T k={KINDS[k].label} />
          </button>
        ))}
      </div>

      <div className="log__chips log__people" role="group" aria-label={t("Nach Person filtern")}>
        <span className="log__chips-label small muted">
          <T k="Person" />
        </span>
        <button className={`log__chip${person === null ? " log__chip--active" : ""}`} onClick={() => setPerson(null)}>
          <T k="Alle Personen" />
        </button>
        {people.map((p) => (
          <button
            key={p.name}
            data-person={p.name}
            className={`log__chip log__chip--person${person === p.name ? " log__chip--active" : ""}`}
            onClick={() => setPerson(person === p.name ? null : p.name)}
            aria-pressed={person === p.name}
          >
            <span className={`log__face${p.online ? " log__face--on" : ""}`}>
              <PersonAvatar name={p.name} seed={p.seed} size={20} />
            </span>
            {p.name}
            <span className="log__chip-count">{entries.filter((e) => e.who === p.name).length}</span>
          </button>
        ))}
      </div>

      {visible.length === 0 ? (
        <p className="muted log__empty">{person ? t("Keine Einträge von {name} in dieser Kategorie.", { name: person }) : t("Keine Einträge in dieser Kategorie.")}</p>
      ) : (
        <ol className="log__timeline">
          {visible.map((e) => (
            <li key={e.id} className={`log__entry log__entry--${kindOf(e.kind)}`}>
              <span className="log__icon">
                <Icon name={KINDS[kindOf(e.kind)].icon} size={16} />
              </span>
              <div className="log__body">
                <div className="log__line">
                  {seedOfWho(e.who) !== undefined && (
                    <span className="log__who-face">
                      <PersonAvatar name={e.who} seed={seedOfWho(e.who)} size={18} />
                    </span>
                  )}
                  <strong>{e.who}</strong>
                  {e.from && e.to && (
                    <span className="small muted">
                      {" "}
                      {who(e.from)} → {who(e.to)}
                    </span>
                  )}{" "}
                  {e.text.startsWith(e.who) ? e.text.slice(e.who.length) : e.text}
                </div>
                <div className="small muted">
                  <time dateTime={new Date(e.at).toISOString()}>{stamp(e.at)}</time>, {kindLabel(kindOf(e.kind))}
                </div>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
