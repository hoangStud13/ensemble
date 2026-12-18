// Humans of the project on the board: avatar with online dot, what they are doing, and lookup by name
// (human assignees and log authors are stored by name).
import { PersonAvatar } from "../../components/AgentAvatar";
import { useT } from "../../lib/i18n";
import { useTeam, type TeamMember } from "../../lib/team";

/** Avatar of a team member with a small online/offline dot. */
export function PersonFace({ member, size = 32 }: { member: TeamMember; size?: number }) {
  const t = useT();
  return (
    <span className="person-face">
      <PersonAvatar name={member.name} seed={member.seed} size={size} />
      <span
        className={`person-face__dot ${member.online ? "is-online" : ""}`}
        title={t(member.online ? "Online" : "Offline")}
        aria-label={t(member.online ? "Online" : "Offline")}
      />
    </span>
  );
}

/** What the member is doing right now, translated (falls back to online/offline). */
export function useActivity() {
  const t = useT();
  return (m: TeamMember) => (m.activity ? t(m.activity, m.activityVars) : t(m.online ? "Online" : "Offline"));
}

/** Team member with that name (human assignee ids and log authors are names). */
export function useMember() {
  const team = useTeam();
  return (name: string | undefined) => (name ? team.find((m) => m.name === name) : undefined);
}
