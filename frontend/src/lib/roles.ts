import type { IconName } from "../components/icons";
import type { AgentStatus, ConnectorId, Priority, Role, TicketStatus } from "./types";

export const ROLES: Record<Role, { label: string; icon: IconName; color: string; duty: string }> = {
  pm: { label: "PM", icon: "chess_queen", color: "#6e56cf", duty: "Plant, zerlegt Aufgaben, entwirft Kundenantworten" },
  frontend: { label: "Frontend", icon: "draw_abstract", color: "#0090ff", duty: "Setzt Oberfläche und Interaktion um" },
  backend: { label: "Backend", icon: "database", color: "#e5484d", duty: "Setzt Logik, Daten und Schnittstellen um" },
  qa: { label: "QA", icon: "bug_report", color: "#30a46c", duty: "Prüft gegen vereinbarte Kriterien, gibt Testbericht zurück" },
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

export const CONNECTORS: Record<ConnectorId, { label: string; icon: IconName; hint: string }> = {
  gmail: { label: "Gmail", icon: "attach_email", hint: "Kundenmails und Angebote" },
  slack: { label: "Slack", icon: "comment_bank", hint: "Kanäle und Threads" },
  drive: { label: "Google Drive", icon: "desktop_cloud", hint: "Dokumente und Meetingnotizen" },
  github: { label: "GitHub", icon: "deployed_code", hint: "Repository und Issues" },
  jira: { label: "Jira", icon: "flowchart", hint: "Bestehende Tickets" },
  calendar: { label: "Kalender", icon: "calendar_month", hint: "Termine und Meetings" },
};
