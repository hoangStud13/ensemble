import { BrandIcon } from "../../components/BrandIcon";
import { Icon } from "../../components/Icon";
import type { IconName } from "../../components/icons";
import { CharacterBust, seedOf } from "../../components/sprites/Character";
import { CONNECTORS } from "../../lib/roles";
import type { ConnectorId } from "../../lib/types";
import type { NoteType, ParsedDoc } from "./ontology";

export const typeIcons: Record<NoteType, IconName> = {
  kunde: "business_center",
  person: "badge",
  projekt: "cognition",
  anforderung: "flag",
  regel: "book",
  feature: "deployed_code",
  entscheidung: "check_circle",
  angebot: "finance",
  meeting: "calendar_month",
  ticket: "flowchart",
  quelle: "attach_email",
  notiz: "ink_pen",
};

// Keep the same mark in the graph's SVG and in the document list.
export function PageIcon({ page, size = 20 }: { page: ParsedDoc; size?: number }) {
  if (page.type === "person") return <CharacterBust seed={seedOf(page.doc.title)} size={size} />;
  return <Icon name={page.doc.id === "project" ? "cognition" : typeIcons[page.type]} size={size} />;
}

/** Mark of the origin the server stores for a context document ("Slack", "Upload", "Text", …). */
export function SourceMark({ source, size = 16 }: { source: string; size?: number }) {
  const connector = (Object.keys(CONNECTORS) as ConnectorId[]).find(c => CONNECTORS[c].label === source);
  if (connector) return <BrandIcon id={connector} size={size} tile={false} />;
  return <Icon name={source === "Upload" ? "attach_file" : "ink_pen"} size={size} />;
}
