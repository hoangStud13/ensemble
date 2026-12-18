import { BrandIcon } from "../../components/BrandIcon";
import { Icon } from "../../components/Icon";
import type { IconName } from "../../components/icons";
import { CharacterBust, seedOf } from "../../components/sprites/Character";
import type { Source } from "../../lib/types";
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
  if (page.source) return <SourceMark source={page.source} size={size} />;
  if (page.type === "person") return <CharacterBust seed={seedOf(page.doc.title)} size={size} />;
  return <Icon name={page.doc.id === "project" ? "cognition" : typeIcons[page.type]} size={size} />;
}

export function SourceMark({ source, size = 16 }: { source: Source; size?: number }) {
  if (source.connector) return <BrandIcon id={source.connector} size={size} tile={false} />;
  return <Icon name={source.kind === "upload" ? "attach_file" : "ink_pen"} size={size} />;
}
