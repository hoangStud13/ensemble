import { memo, type CSSProperties } from "react";
import type { PeerInfo } from "../../../../shared/protocol";
import { inkOn } from "../../lib/color";
import "./cursors.css";

interface Props {
  peers: PeerInfo[];
  bindCursor: (id: string, el: HTMLElement | null) => void;
}

/**
 * One element per remote peer, placed inside the stage they point at.
 * usePresence moves them via transform; the parent must be `position: relative`.
 */
export const CursorLayer = memo(function CursorLayer({ peers, bindCursor }: Props) {
  return (
    <div className="cursor-layer" aria-hidden="true">
      {peers.map((peer) => (
        <div
          key={peer.id}
          ref={(el) => bindCursor(peer.id, el)}
          className="remote-cursor"
          style={{ "--cursor-color": peer.color, "--cursor-ink": inkOn(peer.color) } as CSSProperties}
        >
          <svg width="20" height="22" viewBox="0 0 20 22">
            <path d="M2 1.5v16.2l4.6-4.3 3 6.9 2.9-1.3-3-6.8h6.3z" />
          </svg>
          <span className="remote-cursor__label">{peer.name}</span>
        </div>
      ))}
    </div>
  );
});
