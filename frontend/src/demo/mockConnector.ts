// Connectors (MCP) are mocked for now: each returns one sample document. The document itself is
// real context: it is sent to the server and stored in the project's knowledge base.
import { getLang, translate } from "../lib/i18n";
import { uid } from "../lib/plan";
import { CONNECTORS } from "../lib/roles";
import type { BrainDoc, ConnectorId, Source } from "../lib/types";
import gmail from "./bistro-wien/buchungsregel.md?raw";
import drive from "./bistro-wien/meeting-kickoff.md?raw";
import github from "./mcp/github.md?raw";
import slack from "./mcp/slack.md?raw";
import jira from "./mcp/jira.md?raw";
import calendar from "./mcp/calendar.md?raw";
import gmailEn from "./mcp/en/gmail.md?raw";
import driveEn from "./mcp/en/drive.md?raw";
import githubEn from "./mcp/en/github.md?raw";
import slackEn from "./mcp/en/slack.md?raw";
import jiraEn from "./mcp/en/jira.md?raw";
import calendarEn from "./mcp/en/calendar.md?raw";

// sample content per language, chosen when the connector is connected
const samples: Record<"de" | "en", Record<ConnectorId, string>> = {
  de: { gmail, drive, github, slack, jira, calendar },
  en: { gmail: gmailEn, drive: driveEn, github: githubEn, slack: slackEn, jira: jiraEn, calendar: calendarEn },
};

export function mockConnector(id: ConnectorId): { source: Source; doc: BrainDoc } {
  const content = samples[getLang()][id];
  const source: Source = { id: uid(), kind: "mcp", connector: id, name: translate(CONNECTORS[id].label), docs: 1 };
  const title = /^# (.+)$/m.exec(content)?.[1]?.trim() ?? source.name;
  return { source, doc: { id: uid(), title, content, sourceId: source.id } };
}

/** Label of the source a context document came from, as sent to the server ("Slack", "Upload", "Text"). */
export function sourceLabel(source: Source | undefined): string {
  if (!source) return "Text";
  if (source.kind === "mcp" && source.connector) return CONNECTORS[source.connector].label;
  return source.kind === "upload" ? "Upload" : "Text";
}
