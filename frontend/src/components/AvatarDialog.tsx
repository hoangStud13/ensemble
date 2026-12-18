// Dialog to choose an avatar from the fixed catalog, with a large preview. Used for agents and for one's own profile.
import { T } from "./T";
import { useState } from "react";
import { useT } from "../lib/i18n";
import { ROLES } from "../lib/roles";
import type { Role } from "../lib/types";
import { avatarTile } from "./AgentAvatar";
import { Character, CharacterBust } from "./sprites/Character";
import { AVATAR_CATALOG } from "./sprites/catalog";
import "./avatar-picker.css";

interface Props {
  title: string;
  /** agents wear their role look; omit for humans */
  role?: Role;
  seed: number;
  /** editable name; omit to hide the field */
  name?: string;
  onSave: (seed: number, name?: string) => void;
  onClose: () => void;
  /** shown above the buttons, e.g. when saving the profile failed */
  error?: string | null;
  busy?: boolean;
}

export function AvatarDialog({ title, role, seed, name, onSave, onClose, error, busy }: Props) {
  const t = useT();
  const [picked, setPicked] = useState(seed);
  const [value, setValue] = useState(name ?? "");
  // keep the current look selectable even if it is not in the catalog
  const seeds = AVATAR_CATALOG.includes(seed) ? AVATAR_CATALOG : [seed, ...AVATAR_CATALOG];
  const tint = avatarTile(role);

  return (
    <div className="overlay" onClick={onClose}>
      <div className="overlay__card ad" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="ad__preview">
          <div className="ad__stage" style={{ background: tint.background }}>
            <Character seed={picked} role={role} pose="idle" facing="down" scale={6} />
          </div>
          {name !== undefined && (
            <label className="field">
              <span>{t("Name")}</span>
              <input value={value} maxLength={24} onChange={(e) => setValue(e.target.value)} />
            </label>
          )}
          {role && (
            <span className="ap__role">
              <i style={{ background: ROLES[role].color }} />
              <T k={ROLES[role].label} />
            </span>
          )}
        </div>

        <div className="ad__main">
          <h2>{title}</h2>
          <div className="ad__grid" role="radiogroup" aria-label={t("Avatare")}>
            {seeds.map((s) => (
              <button
                key={s}
                type="button"
                role="radio"
                aria-checked={s === picked}
                className={`ad__option ${s === picked ? "is-on" : ""}`}
                style={{ background: tint.background }}
                onClick={() => setPicked(s)}
              >
                <CharacterBust seed={s} role={role} size={44} />
              </button>
            ))}
          </div>
          {error && <p className="form-error">{error}</p>}
          <div className="row ad__actions">
            <button className="btn btn--ghost" onClick={onClose}>
              <T k="Abbrechen" />
            </button>
            <button
              className="btn btn--primary"
              disabled={busy || (name !== undefined && !value.trim())}
              onClick={() => onSave(picked, name !== undefined ? value.trim() : undefined)}
            >
              <T k="Übernehmen" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
