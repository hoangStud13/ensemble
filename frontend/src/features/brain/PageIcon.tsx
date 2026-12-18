import { Icon } from "../../components/Icon";
import type { IconName } from "../../components/icons";
import { CharacterBust, seedOf } from "../../components/sprites/Character";
import type { NoteType, ParsedDoc } from "./ontology";

export const typeIcons: Record<NoteType, IconName> = {
  kunde: "business_center",
  person: "badge",
  anforderung: "flag",
  regel: "book",
  feature: "deployed_code",
  entscheidung: "check_circle",
  angebot: "finance",
  meeting: "calendar_month",
  quelle: "attach_email",
  notiz: "ink_pen",
};

// Keep the same mark in the graph's SVG and in the document list.
export function PageIcon({ page, size = 20 }: { page: ParsedDoc; size?: number }) {
  if (page.type === "person") return <CharacterBust seed={seedOf(page.doc.title)} size={size} />;
  return <Icon name={page.doc.id === "project" ? "cognition" : typeIcons[page.type]} size={size} />;
}
