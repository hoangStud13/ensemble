import { useState, type FormEvent } from "react";
import { PersonAvatar } from "../../components/AgentAvatar";
import { T } from "../../components/T";
import { useT } from "../../lib/i18n";
import { uid } from "../../lib/plan";
import { useTeam } from "../../lib/team";
import type { CustomerContact } from "../../lib/types";
import type { TabProps } from "../../pages/WorkspacePage";
import { bistro } from "../../demo/customer";
import { Glyph } from "./Glyph";
import facade from "./bistro.svg";

export function Avatar({ name }: { name: string }) {
  const parts = name.trim().split(/\s+/);
  const initials = [parts[0], ...(parts.length > 1 ? parts.slice(-1) : [])]
    .map((word) => Array.from(word)[0]).join("").toUpperCase();
  return <span className="portrait" aria-hidden="true">{initials}</span>;
}

/** Someone on our side: a contact plus the avatar seed and what they are doing right now. */
type Person = CustomerContact & { seed?: number; activity?: string };

function PersonForm({ save, close }: { save: (person: CustomerContact) => void; close: () => void }) {
  const t = useT();
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const field = (name: string) => String(data.get(name) ?? "").trim();
    if (!field("name") || !field("role")) return;
    save({ id: uid(), name: field("name"), role: field("role"), task: field("task"), phone: field("phone") });
  }
  return (
    <form className="contactform" onSubmit={submit} onKeyDown={(e) => { if (e.key === "Escape") close(); }}>
      <strong>{t("Neue Ansprechperson")}</strong>
      <label>{t("Name")}<input name="name" autoFocus required pattern=".*\S.*" maxLength={72} placeholder={t("Vor- und Nachname")} /></label>
      <label>{t("Rolle")}<input name="role" required pattern=".*\S.*" maxLength={60} placeholder={t("z. B. Küchenleitung")} /></label>
      <label>{t("Zuständigkeit (optional)")}<input name="task" maxLength={90} placeholder={t("z. B. Menüplanung")} /></label>
      <label>{t("Telefon (optional)")}<input name="phone" type="tel" maxLength={32} placeholder="+43 …" /></label>
      <div className="actions">
        <button type="button" onClick={close}><T k="Abbrechen" /></button>
        <button className="solid" type="submit"><T k="Anlegen" /></button>
      </div>
    </form>
  );
}

export function CustomerProfile({ project, update }: Pick<TabProps, "project" | "update">) {
  const [full, setFull] = useState(false);
  const [adding, setAdding] = useState(false);
  const [expanded, setExpanded] = useState("");
  const [saved, setSaved] = useState(false);
  const t = useT();
  const people = useTeam();
  const demo = project.id === "bistro-wien" ? bistro : undefined;
  const name = demo ? project.name : project.client || project.name;
  const contacts = [...(demo?.contacts ?? []), ...(project.customerContacts ?? [])];
  // Our side: the real team (you, colleagues, live peers); the demo manager adds phone and task.
  const team: Person[] = people.map((m) => {
    const known = demo?.manager.name === m.name ? demo.manager : undefined;
    return {
      ...known, id: m.id, name: m.name, seed: m.seed,
      role: known?.role ?? t(m.me ? "Du" : m.title ?? "Projektteam"),
      activity: m.online && m.activity ? t(m.activity, m.activityVars) : undefined,
    };
  });

  function add(contact: CustomerContact) {
    update((p) => ({ ...p, customerContacts: [...(p.customerContacts ?? []), contact] }));
    setExpanded(contact.id);
    setSaved(true);
    setAdding(false);
  }
  function toggle(person: CustomerContact, compact = false) {
    setFull(true);
    setSaved(false);
    setExpanded(!compact && expanded === person.id ? "" : person.id);
  }
  const addButton = (
    <button className="addperson" aria-label={t(adding ? "Anlegen abbrechen" : "Ansprechperson hinzufügen")}
      aria-expanded={adding} onClick={() => {setFull(true); setAdding(!adding); setSaved(false); setExpanded("");}}>
      <Glyph name={adding ? "x" : "plus"} />
    </button>
  );
  const face = (p: Person, size: number) => p.seed === undefined ? <Avatar name={p.name} />
    : <PersonAvatar name={p.name} seed={p.seed} size={size} />;
  function person(p: Person) {
    const open = expanded === p.id;
    return (
      <div key={p.id}>
        <button className="person" onClick={() => toggle(p)} aria-expanded={open}>
          {face(p, 34)}
          <span><b>{p.name}</b><small>{p.role}</small></span>
          <Glyph name={open ? "down" : "right"} />
        </button>
        {open && <div className="details">
          {p.activity && <div className="info activity"><span className="online" aria-hidden="true" />{p.activity}</div>}
          {p.task && <div className="info"><Glyph name="check" />{p.task}</div>}
          {p.phone && <div className="info"><Glyph name="phone" />{p.phone}</div>}
          {!p.task && !p.phone && !p.activity && <div className="info"><Glyph name="building" />{name}</div>}
        </div>}
      </div>
    );
  }
  return (
    <aside className={full ? "surface" : "surface collapsed"}>
      <div className="compact">
        {demo && <span className="seal" aria-hidden="true">Bw</span>}
        <div><h1>{name}</h1><p className="mut">{demo?.industry}</p></div>
        <button className="outline" aria-expanded={full} onClick={() => setFull(!full)}>
          <Glyph name={full ? "down" : "building"} /><T k="Profil" />
        </button>
        {!full && <div className="minipeople">
          {[...contacts, ...team].map((p) => <button key={p.id} onClick={() => toggle(p, true)}>
            {face(p, 27)}<span>{p.name}<small>{p.role}</small></span>
          </button>)}
          {addButton}
        </div>}
      </div>
      <div className="full">
        {demo && <img className="art" src={facade} alt="" />}
        <div className="identity">
          <h1>{name}</h1>
          {demo ? <>
            <p className="mut">{demo.industry}</p>
            <div className="info"><Glyph name="pin" />{demo.address}</div>
            <div className="info"><Glyph name="globe" />{demo.website}</div>
            <div className="info"><Glyph name="phone" />{demo.phone}</div>
          </> : <p>{project.description}</p>}
        </div>
        <div className="contact-section">
          <div className="contactsTitle"><h3><T k="Ansprechpersonen" /></h3>{addButton}</div>
          {adding && <PersonForm save={add} close={() => setAdding(false)} />}
          {saved && <div className="saved" role="status"><Glyph name="check" />{t("Ansprechperson angelegt")}</div>}
          {!contacts.length && !adding && <p className="mut">{t("Noch keine Ansprechpersonen.")}</p>}
          {contacts.map(person)}
        </div>
        <div className="contact-section">
          <h3>{t("Bei Ensemble zuständig")}</h3>
          {team.length ? team.map(person) : <p className="mut">{t("Noch niemand zugeordnet.")}</p>}
        </div>
      </div>
    </aside>
  );
}
