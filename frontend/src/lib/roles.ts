import type { AgentStatus, ConnectorId, Priority, Role, TicketStatus } from "./types";

// colors keep a text contrast of at least 3 on light and dark surfaces (used as text, too)
export const ROLES: Record<Role, { label: string; color: string; duty: string }> = {
  pm: { label: "PM", color: "#7d65da", duty: "Plant, zerlegt Aufgaben, entwirft Kundenantworten" },
  frontend: { label: "Frontend", color: "#1f86e6", duty: "Setzt Oberfläche und Interaktion um" },
  backend: { label: "Backend", color: "#e5484d", duty: "Setzt Logik, Daten und Schnittstellen um" },
  qa: { label: "QA", color: "#2c9860", duty: "Prüft gegen vereinbarte Kriterien, gibt Testbericht zurück" },
};

export const ROLE_ORDER: Role[] = ["pm", "frontend", "backend", "qa"];

export const AGENT_STATUS: Record<AgentStatus, string> = {
  idle: "Bereit",
  working: "Arbeitet",
  waiting: "Wartet auf Antwort",
  blocked: "Blockiert",
};

export const COLUMNS: { id: TicketStatus; label: string }[] = [
  { id: "backlog", label: "Backlog" },
  { id: "doing", label: "In Arbeit" },
  { id: "qa", label: "QA-Prüfung" },
  { id: "review", label: "Freigabe" },
  { id: "done", label: "Erledigt" },
];

export const PRIORITIES: Priority[] = ["hoch", "mittel", "niedrig"];

export const CONNECTORS: Record<ConnectorId, { label: string; hint: string }> = {
  gmail: { label: "Gmail", hint: "Kundenmails und Angebote" },
  slack: { label: "Slack", hint: "Kanäle und Threads" },
  drive: { label: "Google Drive", hint: "Dokumente und Meetingnotizen" },
  github: { label: "GitHub", hint: "Repository und Issues" },
  jira: { label: "Jira", hint: "Bestehende Tickets" },
  calendar: { label: "Google Kalender", hint: "Termine und Meetings" },
};
