import { useState, type FormEvent } from "react";
import { uid } from "../../lib/plan";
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

function PersonForm({ save, close }: { save: (person: CustomerContact) => void; close: () => void }) {
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const field = (name: string) => String(data.get(name) ?? "").trim();
    if (!field("name") || !field("role")) return;
    save({ id: uid(), name: field("name"), role: field("role"), task: field("task"), phone: field("phone") });
  }
  return (
    <form className="contactform" onSubmit={submit} onKeyDown={(e) => { if (e.key === "Escape") close(); }}>
      <strong>Neue Ansprechperson</strong>
      <label>Name<input name="name" autoFocus required pattern=".*\S.*" maxLength={72} placeholder="Vor- und Nachname" /></label>
      <label>Rolle<input name="role" required pattern=".*\S.*" maxLength={60} placeholder="z. B. Küchenleitung" /></label>
      <label>Zuständigkeit (optional)<input name="task" maxLength={90} placeholder="z. B. Menüplanung" /></label>
      <label>Telefon (optional)<input name="phone" type="tel" maxLength={32} placeholder="+43 …" /></label>
      <div className="actions">
        <button type="button" onClick={close}>Abbrechen</button>
        <button className="solid" type="submit">Anlegen</button>
      </div>
    </form>
  );
}

export function CustomerProfile({ project, update }: Pick<TabProps, "project" | "update">) {
  const [full, setFull] = useState(false);
  const [adding, setAdding] = useState(false);
  const [expanded, setExpanded] = useState("");
  const [saved, setSaved] = useState(false);
  const demo = project.id === "bistro-wien" ? bistro : undefined;
  const name = demo ? project.name : project.client || project.name;
  const contacts = [...(demo?.contacts ?? []), ...(project.customerContacts ?? [])];
  const team: CustomerContact[] = demo ? [demo.manager] : project.members.map((member) => ({
    id: member.id, name: member.name, role: "Projektteam",
  }));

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
    <button className="addperson" aria-label={adding ? "Anlegen abbrechen" : "Ansprechperson hinzufügen"}
      aria-expanded={adding} onClick={() => {setFull(true); setAdding(!adding); setSaved(false); setExpanded("");}}>
      <Glyph name={adding ? "x" : "plus"} />
    </button>
  );
  function person(p: CustomerContact) {
    const open = expanded === p.id;
    return (
      <div key={p.id}>
        <button className="person" onClick={() => toggle(p)} aria-expanded={open}>
          <Avatar name={p.name} />
          <span><b>{p.name}</b><small>{p.role}</small></span>
          <Glyph name={open ? "down" : "right"} />
        </button>
        {open && <div className="details">
          {p.task && <div className="info"><Glyph name="check" />{p.task}</div>}
          {p.phone && <div className="info"><Glyph name="phone" />{p.phone}</div>}
          {!p.task && !p.phone && <div className="info"><Glyph name="building" />{name}</div>}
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
          <Glyph name={full ? "down" : "building"} />Profil
        </button>
        {!full && <div className="minipeople">
          {[...contacts, ...team].map((p) => <button key={p.id} onClick={() => toggle(p, true)}>
            <Avatar name={p.name} /><span>{p.name}<small>{p.role}</small></span>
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
          <div className="contactsTitle"><h3>Ansprechpersonen</h3>{addButton}</div>
          {adding && <PersonForm save={add} close={() => setAdding(false)} />}
          {saved && <div className="saved" role="status"><Glyph name="check" />Ansprechperson angelegt</div>}
          {!contacts.length && !adding && <p className="mut">Noch keine Ansprechpersonen.</p>}
          {contacts.map(person)}
        </div>
        <div className="contact-section">
          <h3>Bei Ensemble zuständig</h3>
          {team.length ? team.map(person) : <p className="mut">Noch niemand zugeordnet.</p>}
        </div>
      </div>
    </aside>
  );
}
