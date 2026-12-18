import { ROLES } from "../../lib/roles";
import type { BuildAgent } from "../../../../shared/build";

/** Agent name with its role. Read-only: the server owns the team. */
export function AgentName({ agent }: { agent: Pick<BuildAgent, "name" | "role"> }) {
  return (
    <span className="agent-name">
      <span className="agent-name__text">
        <strong>{agent.name}</strong>
        <span className="agent-name__role" style={{ color: ROLES[agent.role].color }}>
          {ROLES[agent.role].label}
        </span>
      </span>
    </span>
  );
}
