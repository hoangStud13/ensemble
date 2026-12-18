import { useState } from "react";
import { AvatarDialog } from "../../components/AvatarDialog";
import { Icon } from "../../components/Icon";
import { seedOf } from "../../components/sprites/Character";
import { ROLES } from "../../lib/roles";
import type { Agent } from "../../lib/types";
import { useT } from "../../lib/i18n";

interface Props {
  agent: Agent;
  onEdit: (name: string, avatar: number) => void;
}

/** Agent name with its role; the pencil opens name and avatar selection. */
export function AgentName({ agent, onEdit }: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);

  return (
    <span className="agent-name">
      <span className="agent-name__text">
        <strong>{agent.name}</strong>
        <span className="agent-name__role" style={{ color: ROLES[agent.role].color }}>
          {t(ROLES[agent.role].label)}
        </span>
      </span>
      <button
        type="button"
        className="icon-btn agent-name__edit"
        title={t("Name und Aussehen ändern")}
        aria-label={t("Name und Aussehen ändern")}
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
      >
        <Icon name="ink_pen" size={13} />
      </button>
      {open && (
        <AvatarDialog
          title={t("{name} bearbeiten", { name: agent.name })}
          role={agent.role}
          seed={agent.avatar ?? seedOf(agent.id)}
          name={agent.name}
          onSave={(avatar, name) => {
            onEdit(name ?? agent.name, avatar);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      )}
    </span>
  );
}
