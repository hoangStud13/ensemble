import { useEffect, useRef } from "react";
import type { TabProps } from "../../pages/WorkspacePage";
import { simulateTick } from "./logic";

const TICK_MS = 4000;

/** Mock agent activity: advances working agents every few seconds (F05, F06). */
export function useLiveAgents(update: TabProps["update"], enabled = true) {
  // `update` is a new function on every render; keep the latest in a ref so the interval runs steadily.
  const updateRef = useRef(update);
  updateRef.current = update;

  useEffect(() => {
    // Once the server runs the real agents, the mock stays out of their way.
    if (!enabled) return;
    const id = setInterval(() => updateRef.current(simulateTick), TICK_MS);
    return () => clearInterval(id);
  }, [enabled]);
}
