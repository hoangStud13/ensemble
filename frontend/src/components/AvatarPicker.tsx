// Name and look of one agent in the project wizard: preview, name field, and the avatar gallery in a dialog.
import { T } from "./T";
import { useState } from "react";
import { useT } from "../lib/i18n";
import { ROLES } from "../lib/roles";
import type { Agent } from "../lib/types";
import { avatarTile } from "./AgentAvatar";
import { AvatarDialog } from "./AvatarDialog";
import { Character, seedOf } from "./sprites/Character";
import "./avatar-picker.css";

interface Props {
  agent: Agent;
  onChange: (patch: Partial<Pick<Agent, "name" | "avatar">>) => void;
}

export function AvatarPicker({ agent, onChange }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const seed = agent.avatar ?? seedOf(agent.id);
  const role = ROLES[agent.role];

  return (
    <div className="ap">
      <button type="button" className="ap__stage" style={{ background: avatarTile(agent.role).background }} onClick={() => setOpen(true)} title={t("Aussehen wählen")}>
        <Character seed={seed} role={agent.role} pose="idle" facing="down" scale={4} />
      </button>
      <div className="ap__body">
        <span className="ap__role">
          <i style={{ background: role.color }} />
          <T k="{role}-Agent" vars={{ role: role.label }} />
        </span>
        <input
          className="ap__name"
          value={agent.name}
          maxLength={24}
          onChange={(e) => onChange({ name: e.target.value })}
          aria-label={t("Name des {role}-Agenten", { role: t(role.label) })}
        />
        <button type="button" className="btn btn--sm ap__choose" onClick={() => setOpen(true)}>
          <T k="Aussehen wählen" />
        </button>
      </div>
      {open && (
        <AvatarDialog
          title={t("Aussehen von {name}", { name: agent.name || t(role.label) })}
          role={agent.role}
          seed={seed}
          onSave={(avatar) => {
            onChange({ avatar });
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </div>
  );
}
