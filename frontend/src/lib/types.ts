// Frontend data model. Everything here is mocked locally until the backend exists.

export type Role = "pm" | "frontend" | "backend" | "qa";

export type AgentStatus = "idle" | "working" | "waiting" | "blocked";

export interface Agent {
  id: string;
  role: Role;
  name: string;
  status: AgentStatus;
  ticketId?: string;
  step?: string;
  files: string[];
  /** seed of the generated pixel avatar */
  avatar?: number;
}

export interface Member {
  id: string;
  name: string;
  color: string;
  /** job in the project, a German i18n key, e.g. "Product Owner" */
  title?: string;
  /** simulated colleague of the demo project (works on a timer, see lib/team.tsx) */
  demo?: boolean;
}

export type TicketStatus = "backlog" | "doing" | "qa" | "review" | "done";
export type Priority = "hoch" | "mittel" | "niedrig";

export interface Assignee {
  kind: "agent" | "human";
  id: string;
}

export interface Ticket {
  id: string;
  key: string;
  title: string;
  description: string;
  role: Role;
  priority: Priority;
  status: TicketStatus;
  assignee?: Assignee;
  createdBy: "pm" | "user";
  dependsOn: string[];
  /** QA test report, set when QA sends a ticket back */
  report?: string;
}

export interface Question {
  id: string;
  ticketId: string;
  agentId: string;
  text: string;
  options: string[];
  answer?: { option: string; by: string; at: number };
}

export type ConnectorId = "gmail" | "slack" | "drive" | "github" | "jira" | "calendar";

export interface Source {
  id: string;
  kind: "mcp" | "upload" | "text";
  connector?: ConnectorId;
  name: string;
  docs: number;
  /** MCP settings chosen before connecting */
  config?: McpConfig;
}

/** Connection settings for one MCP connector. The token itself is never stored in the browser. */
export interface McpConfig {
  server: string;
  auth: "oauth" | "token";
  scope: string;
  readOnly: boolean;
  autoSync: boolean;
}

export interface BrainDoc {
  id: string;
  title: string;
  content: string;
  sourceId?: string;
  path?: string;
  original?: string;
  ticketId?: string;
  /** confirmed decision from an answered question (F07 → F01) */
  decision?: boolean;
}

export interface LogEntry {
  id: string;
  at: number;
  who: string;
  text: string;
  kind: "freigabe" | "antwort" | "zuweisung" | "agent" | "kunde";
  /** for messages between participants: agent id or "human" */
  from?: string;
  to?: string;
}

export interface CustomerMessage {
  id: string;
  from: string;
  at: number;
  text: string;
  /** PM agent draft; stays a draft until a human checked scope and cost */
  draft?: string;
  impact?: string;
  sentAt?: number;
  /** who checked and sent the reply */
  sentBy?: string;
  review?: { by: string; at: number };
}

export interface CustomerContact {
  id: string;
  name: string;
  role: string;
  task?: string;
  phone?: string;
}

export interface Project {
  id: string;
  name: string;
  client: string;
  description: string;
  createdAt: number;
  sources: Source[];
  brain: BrainDoc[];
  agents: Agent[];
  members: Member[];
  tickets: Ticket[];
  questions: Question[];
  log: LogEntry[];
  customer: CustomerMessage[];
  customerContacts?: CustomerContact[];
}

export interface User {
  name: string;
  email: string;
  /** seed of the chosen pixel avatar (profile) */
  avatar?: number;
}
