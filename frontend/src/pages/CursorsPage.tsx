import { CursorLayer } from "../features/cursors/CursorLayer";
import { useCursorPresence, type PresenceStatus } from "../features/cursors/useCursorPresence";
import { currentRoomId } from "../lib/config";

const STATUS_TEXT: Record<PresenceStatus, string> = {
  connecting: "Verbinde…",
  online: "Live",
  full: "Raum voll",
  offline: "Offline – neuer Versuch…",
};

export function CursorsPage() {
  const roomId = currentRoomId();
  const { status, self, peers, max, bindCursor } = useCursorPresence(roomId);
  const online = peers.length + (self ? 1 : 0);

  return (
    <div className="page">
      <header className="topbar">
        <div className="topbar__brand">
          Ensemble <span className="topbar__room">#{roomId}</span>
        </div>

        <div className="topbar__presence">
          <ul className="avatars">
            {self && (
              <li className="avatar avatar--self" style={{ background: self.color }} title={`${self.name} (du)`}>
                Du
              </li>
            )}
            {peers.map((p) => (
              <li key={p.id} className="avatar" style={{ background: p.color }} title={p.name}>
                {p.name.replace(/\D/g, "") || p.name[0]}
              </li>
            ))}
          </ul>
          <span className={`status status--${status}`}>
            <span className="status__dot" />
            {STATUS_TEXT[status]} · {online}/{max}
          </span>
        </div>
      </header>

      <main className="board">
        <p className="board__hint">
          Bewege die Maus. Alle auf dieser Seite sehen deinen Cursor live.
          <br />
          Zum Testen die Seite in mehreren Tabs oder Browsern öffnen (max. {max} Personen).
        </p>
      </main>

      {status === "full" && (
        <div className="overlay" role="alertdialog" aria-labelledby="full-title">
          <div className="overlay__card">
            <h2 id="full-title">Raum ist voll</h2>
            <p>In diesem Raum sind bereits {max} Personen. Versuch es gleich nochmal.</p>
            <button type="button" onClick={() => location.reload()}>
              Erneut versuchen
            </button>
          </div>
        </div>
      )}

      <CursorLayer peers={peers} bindCursor={bindCursor} />
    </div>
  );
}
