import { uid } from "../lib/plan";
import { CONNECTORS } from "../lib/roles";
import type { BrainDoc, ConnectorId, Source } from "../lib/types";
import gmail from "./bistro-wien/buchungsregel.md?raw";
import drive from "./bistro-wien/meeting-kickoff.md?raw";
import github from "./mcp/github.md?raw";
import slack from "./mcp/slack.md?raw";
import jira from "./mcp/jira.md?raw";
import calendar from "./mcp/calendar.md?raw";

const samples = { gmail, drive, github, slack, jira, calendar };

export function mockConnector(id: ConnectorId): { source: Source; doc: BrainDoc } {
  const content = samples[id];
  const source: Source = { id: uid(), kind: "mcp", connector: id, name: CONNECTORS[id].label + " · Demo", docs: 1 };
  const title = /^# (.+)$/m.exec(content)?.[1]?.trim() ?? source.name;
  return { source, doc: { id: uid(), title, content, sourceId: source.id } };
}
