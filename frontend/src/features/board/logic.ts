import { agentContext, compileWiki, wikiFilename } from "../brain/ontology";
// Pure board actions on a Project. Used by the UI and the live simulation; all return a new Project.
import { uid } from "../../lib/plan";
import { PRIORITIES } from "../../lib/roles";
import { getLang, translate } from "../../lib/i18n";
import { logEntry } from "../../lib/store";
import type { Agent, Assignee, Project, Role, Ticket, TicketStatus } from "../../lib/types";

export function assigneeName(p: Project, a: Assignee | undefined): string {
  if (!a) return translate("Niemand");
  if (a.kind === "human") return a.id;
  return p.agents.find((x) => x.id === a.id)?.name ?? translate("Unbekannt");
}

export function initials(name: string): string {
  return name
    .split(/[\s-]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

/** Release every agent that is working on ticketId (except keepId). */
function releaseAgents(agents: Agent[], ticketId: string, keepId?: string): Agent[] {
  return agents.map((a) =>
    a.ticketId === ticketId && a.id !== keepId ? { ...a, status: "idle", ticketId: undefined, step: undefined, files: [] } : a,
  );
}

function startWork(a: Agent, t: Ticket, step = translate("Startet: {title}", { title: t.title })): Agent {
  return { ...a, status: "working", ticketId: t.id, step, files: [] };
}

export function assignTicket(p: Project, ticketId: string, to: Assignee | undefined, me: string): Project {
  const t = p.tickets.find((x) => x.id === ticketId);
  if (!t) return p;
  let agents = releaseAgents(p.agents, t.id, to?.kind === "agent" ? to.id : undefined);
  let status = t.status;
  const agent = to?.kind === "agent" ? agents.find((a) => a.id === to.id) : undefined;
  if (agent && agent.status === "idle" && (t.status === "backlog" || t.status === "doing")) {
    status = "doing";
    agents = agents.map((a) => (a.id === agent.id ? startWork(a, t) : a));
  }
  const link = to?.kind === "agent" ? { from: "human", to: to.id } : undefined;
  const log = to ? [...p.log, logEntry(me, translate("{me} hat {key} an {to} zugewiesen", { me, key: t.key, to: assigneeName(p, to) }), "zuweisung", link)] : p.log;
  return {
    ...p,
    agents,
    log,
    tickets: p.tickets.map((x) => (x.id === t.id ? { ...x, assignee: to, status } : x)),
  };
}

/** New name and avatar for an agent (from the edit dialog). */
export function editAgent(p: Project, agentId: string, name: string, avatar: number): Project {
  const clean = name.trim();
  return { ...p, agents: p.agents.map((a) => (a.id === agentId ? { ...a, name: clean || a.name, avatar } : a)) };
}

export function moveTicket(p: Project, ticketId: string, status: TicketStatus): Project {
  const t = p.tickets.find((x) => x.id === ticketId);
  if (!t || t.status === status) return p;
  // Moving a ticket away from active work stops the agent on it.
  const agents = status === "doing" || status === "qa" ? p.agents : releaseAgents(p.agents, t.id);
  return { ...p, agents, tickets: p.tickets.map((x) => (x.id === t.id ? { ...x, status } : x)) };
}

export function saveTicket(p: Project, t: Ticket): Project {
  const exists = p.tickets.some((x) => x.id === t.id);
  return { ...p, tickets: exists ? p.tickets.map((x) => (x.id === t.id ? t : x)) : [...p.tickets, t] };
}

export function deleteTicket(p: Project, ticketId: string): Project {
  return {
    ...p,
    agents: releaseAgents(p.agents, ticketId),
    tickets: p.tickets
      .filter((x) => x.id !== ticketId)
      .map((x) => ({ ...x, dependsOn: x.dependsOn.filter((d) => d !== ticketId) })),
    questions: p.questions.filter((q) => q.ticketId !== ticketId || q.answer),
  };
}

export function nextKey(p: Project): string {
  let prefix = p.name.replace(/[^A-Za-zÄÖÜäöü]/g, "").slice(0, 3).toUpperCase() || "ENS";
  let max = 0;
  for (const t of p.tickets) {
    const m = /^(.*)-(\d+)$/.exec(t.key);
    if (!m) continue;
    prefix = m[1]!;
    max = Math.max(max, Number(m[2]));
  }
  return `${prefix}-${max + 1}`;
}

export function newTicket(p: Project): Ticket {
  return {
    id: uid(),
    key: nextKey(p),
    title: "",
    description: "",
    role: "frontend",
    priority: "mittel",
    status: "backlog",
    createdBy: "user",
    dependsOn: [],
  };
}

export function answerQuestion(p: Project, questionId: string, option: string, me: string): Project {
  const q = p.questions.find((x) => x.id === questionId);
  if (!q || q.answer || !q.options.includes(option)) return p; // first valid answer wins
  const t = p.tickets.find((x) => x.id === q.ticketId);
  const agent = p.agents.find((a) => a.id === q.agentId);
  const content = translate("**Frage** ({agent}, {key}): {text}\n\n**Antwort:** {option}\n\n_Entschieden von {me} am {date}_", {
    agent: agent?.name ?? "Agent",
    key: t?.key ?? "?",
    text: q.text,
    option,
    me,
    date: new Date().toLocaleString(getLang() === "en" ? "en-GB" : "de-AT"),
  });
  return {
    ...p,
    questions: p.questions.map((x) => (x.id === q.id ? { ...x, answer: { option, by: me, at: Date.now() } } : x)),
    agents: p.agents.map((a) =>
      a.id === q.agentId ? { ...a, status: "working", ticketId: a.ticketId ?? q.ticketId, step: translate("Setzt Antwort um") } : a,
    ),
    brain: [...p.brain, { id: uid(), title: translate("Entscheidung: {text}", { text: q.text }), content, decision: true, ticketId: q.ticketId }],
    log: [...p.log, logEntry(me, translate("{me} hat Rückfrage zu {key} beantwortet: {option}", { me, key: t?.key ?? "?", option }), "antwort", { from: "human", to: q.agentId })],
  };
}

export function approveTicket(p: Project, ticketId: string, me: string): Project {
  const t = p.tickets.find((x) => x.id === ticketId);
  if (!t) return p;
  return {
    ...moveTicket(p, ticketId, "done"),
    log: [...p.log, logEntry(me, translate("{me} hat {key} freigegeben", { me, key: t.key }), "freigabe")],
  };
}

export function requestFix(p: Project, ticketId: string, report: string, me: string): Project {
  const t = p.tickets.find((x) => x.id === ticketId);
  if (!t) return p;
  const dev = p.agents.find((a) => a.role === t.role);
  return {
    ...p,
    tickets: p.tickets.map((x) =>
      x.id === t.id
        ? { ...x, status: "doing", report: translate("Korrektur ({me}): {report}", { me, report }), assignee: dev ? { kind: "agent", id: dev.id } : x.assignee }
        : x,
    ),
    log: [...p.log, logEntry(me, translate("{me} hat Korrektur für {key} angefordert", { me, key: t.key }), "freigabe")],
  };
}

// ---------- Live simulation (F05, F06) ----------

const STEPS: Record<Role, string[]> = {
  pm: ["Formuliert Akzeptanzkriterien", "Stimmt Abhängigkeiten ab"],
  frontend: ["Baut Komponente", "Verdrahtet Zustand und Validierung", "Prüft Darstellung mobil"],
  backend: ["Entwirft Endpunkt", "Implementiert Fachlogik", "Schreibt Unit-Tests"],
  qa: ["Liest Akzeptanzkriterien", "Führt Testfälle aus", "Prüft Grenzwerte"],
};

const FILES: Record<Role, string[][]> = {
  pm: [["docs/kriterien.md"], ["docs/plan.md"]],
  frontend: [["src/widget/BookingForm.tsx"], ["src/widget/BookingForm.tsx", "src/widget/useBooking.ts"], ["src/widget/booking.css"]],
  backend: [["src/api/bookings.ts"], ["src/booking/rule.ts"], ["src/booking/rule.test.ts"]],
  qa: [["tests/booking.spec.ts"], ["tests/booking.spec.ts", "tests/fixtures.ts"], ["tests/limits.spec.ts"]],
};

const FAILURES = [
  "Test fehlgeschlagen: 7 Gäste zeigt noch „Direkt buchen“ statt „Anfrage senden“.",
  "Test fehlgeschlagen: Bei 13 Gästen fehlt die Telefonnummer.",
  "Test fehlgeschlagen: Fehlermeldung erscheint auf Englisch.",
  "Test fehlgeschlagen: Formular lässt 0 Gäste zu.",
];

const rank = (t: Ticket) => PRIORITIES.indexOf(t.priority);
const pick = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)]!;

/** Finds the next ticket for an idle agent, or undefined. */
function nextTicketFor(p: Project, a: Agent, busy: Set<string>): Ticket | undefined {
  const mine = (t: Ticket) => t.assignee?.kind === "agent" && t.assignee.id === a.id;
  const free = p.tickets.filter((t) => !busy.has(t.id));
  // 1. tickets handed to me (returned by QA, or waiting for my test)
  const handed = free.find((t) => mine(t) && (t.status === "doing" || (a.role === "qa" && t.status === "qa")));
  if (handed) return handed;
  // 2. backlog of my role, assigned to me or nobody, dependencies done, highest priority first
  const done = new Set(p.tickets.filter((t) => t.status === "done").map((t) => t.id));
  return free
    .filter((t) => t.status === "backlog" && t.role === a.role && (!t.assignee || mine(t)))
    .filter((t) => t.dependsOn.every((d) => done.has(d)))
    .sort((x, y) => rank(x) - rank(y))[0];
}

/** One simulation tick: every working agent advances one step; idle agents pick up work. */
export function simulateTick(p: Project): Project {
  let tickets = p.tickets;
  let wiki: ReturnType<typeof compileWiki> | undefined;
  const log = [...p.log];
  const setTicket = (id: string, patch: Partial<Ticket>) => {
    tickets = tickets.map((t) => (t.id === id ? { ...t, ...patch } : t));
  };
  const busy = new Set(p.agents.map((a) => a.ticketId).filter((x): x is string => !!x));
  const firstQa = p.agents.find((a) => a.role === "qa");

  const agents = p.agents.map((a): Agent => {
    const waiting = p.questions.some((q) => q.agentId === a.id && !q.answer);
    if (waiting || a.status === "waiting" || a.status === "blocked") return a;

    if (a.status === "idle") {
      const t = nextTicketFor({ ...p, tickets }, a, busy);
      if (!t) return a;
      busy.add(t.id);
      if (t.status === "backlog") {
        setTicket(t.id, { status: "doing", assignee: { kind: "agent", id: a.id } });
        const pm = p.agents.find((x) => x.role === "pm");
        if (pm && pm.id !== a.id) log.push(logEntry(pm.name, translate("{from} → {to}: {key} zugewiesen", { from: pm.name, to: a.name, key: t.key }), "agent", { from: pm.id, to: a.id }));
      }
      return startWork(a, t, translate(t.status === "qa" ? "Prüft {key}: {title}" : "Startet: {title}", { key: t.key, title: t.title }));
    }

    // working
    const t = tickets.find((x) => x.id === a.ticketId);
    if (!t || (t.status !== "doing" && t.status !== "qa")) {
      return { ...a, status: "idle", ticketId: undefined, step: undefined, files: [] };
    }
    const steps = STEPS[a.role];
    // steps are stored in the language that was active when they were set
    const i = steps.findIndex((s) => s === a.step || translate(s) === a.step) + 1;
    if (i === 0 && !a.step?.startsWith("Wiki: ")) {
      wiki ??= compileWiki(p);
      const pages = agentContext(wiki, a.role, t);
      return {
        ...a,
        step: "Wiki: " + pages[0].doc.title,
        files: ["wiki/index.md", ...pages.slice(0, 3).map(d => "wiki/" + wikiFilename(d))],
      };
    }
    if (i < steps.length) return { ...a, step: translate(steps[i]!), files: FILES[a.role][i] ?? [] };

    // finished all steps
    const idle: Agent = { ...a, status: "idle", ticketId: undefined, step: undefined, files: [] };
    if ((a.role === "frontend" || a.role === "backend") && firstQa) {
      setTicket(t.id, { status: "qa", assignee: { kind: "agent", id: firstQa.id } });
      log.push(logEntry(a.name, translate("{from} → {to}: {key} übergeben", { from: a.name, to: firstQa.name, key: t.key }), "agent", { from: a.id, to: firstQa.id }));
    } else if (a.role === "qa" && t.status === "qa" && t.role !== "qa" && Math.random() < 0.25) {
      // only developer work can be sent back; QA's own tickets go straight to review
      const dev = p.agents.find((x) => x.role === t.role) ?? a;
      const report = translate(pick(FAILURES));
      setTicket(t.id, { status: "doing", report, assignee: { kind: "agent", id: dev.id } });
      log.push(logEntry(a.name, translate("{from} → {to}: {key} zurückgegeben. {report}", { from: a.name, to: dev.name, key: t.key, report }), "agent", { from: a.id, to: dev.id }));
    } else {
      setTicket(t.id, { status: "review", report: undefined });
      log.push(logEntry(a.name, translate("{from} → Team: {key} bereit zur Freigabe", { from: a.name, key: t.key }), "agent", { from: a.id, to: "human" }));
    }
    return idle;
  });

  return { ...p, agents, tickets, log };
}


