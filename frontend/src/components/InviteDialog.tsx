// Invite link of the open project, used by the "Einladen" button in the workspace header and by
// "Teilen" in the preview. Only a join link lets someone who is not a member yet into the project.
import { useEffect, useRef, useState } from "react";
import { errorMessage } from "../lib/api";
import { useBuild } from "../lib/build";
import { useT } from "../lib/i18n";
import type { Member } from "../lib/types";
import { PersonAvatar } from "./AgentAvatar";
import { T } from "./T";

export function InviteDialog({ members, onClose }: { members: Member[]; onClose: () => void }) {
  const { invite } = useBuild();
  const t = useT();
  const [link, setLink] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const field = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let stale = false;
    // The server keeps one link per project, so asking again on every open returns the same one.
    invite()
      .then((url) => !stale && setLink(url))
      .catch((err: unknown) => !stale && setError(errorMessage(err)));
    return () => {
      stale = true;
    };
  }, [invite]);

  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      // Clipboard blocked (e.g. plain http on another host): the field is selected for manual copy.
      field.current?.select();
    }
  }

  return (
    <div className="overlay" onClick={onClose}>
      <div className="overlay__card invite" role="dialog" aria-label={t("Teammitglieder einladen")} onClick={(e) => e.stopPropagation()}>
        <h2>{t("Teammitglieder einladen")}</h2>
        <p className="muted">{t("Wer diesen Link öffnet und sich anmeldet, wird Mitglied und arbeitet live mit.")}</p>
        {error && <p className="form-error">{error}</p>}
        {!link && !error && <p className="muted">{t("Link wird erstellt …")}</p>}
        {link && (
          <div className="row">
            <input ref={field} className="invite__link" readOnly value={link} onFocus={(e) => e.target.select()} />
            <button className="btn btn--primary" onClick={() => void copy()}>
              <T k={copied ? "Kopiert" : "Link kopieren"} />
            </button>
          </div>
        )}
        <h3 className="invite__sub">{t("Mitglieder ({n})", { n: members.length })}</h3>
        <ul className="invite__members">
          {members.map((m) => (
            <li key={m.id} className="row">
              <PersonAvatar name={m.name} seed={m.avatar} size={24} />
              <span>{m.name}</span>
              {m.role === "owner" && <span className="badge">
                  <T k="Inhaber" />
                </span>}
              {m.online && <span className="badge badge--ok">
                  <T k="online" />
                </span>}
            </li>
          ))}
        </ul>
        <div className="row invite__actions">
          <button className="btn btn--ghost" onClick={onClose}>
            <T k="Schließen" />
          </button>
        </div>
      </div>
    </div>
  );
}
