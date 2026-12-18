function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  const value = raw === undefined ? NaN : Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export const config = {
  port: intFromEnv("PORT", 8787),
  maxUsersPerRoom: intFromEnv("MAX_USERS_PER_ROOM", 5),
  /** Pings every client at this interval and drops any that did not answer the previous ping. */
  heartbeatMs: intFromEnv("HEARTBEAT_MS", 15_000),
  /** Minimum gap between two accepted cursor updates from one client (~60 Hz cap). */
  minCursorIntervalMs: 15,
  /** Cursor updates are lossy: skip them for a client whose socket buffer is backed up. */
  maxBufferedBytes: 64 * 1024,
} as const;
