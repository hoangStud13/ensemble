function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  const value = raw === undefined ? NaN : Number.parseInt(raw, 10);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

export const config = {
  /** Elastic Beanstalk sets PORT (8080) and puts nginx in front on port 80. */
  port: intFromEnv("PORT", 8787),
  /** Built frontend to serve. The deploy bundle puts it in ./public next to server.js. */
  staticDir: process.env.STATIC_DIR ?? "public",
  /** Project data (state, uploads, knowledge base, built sites), one folder per project. */
  dataDir: process.env.DATA_DIR ?? "data",
  maxUsersPerRoom: intFromEnv("MAX_USERS_PER_ROOM", 5),
  /** Pings every client at this interval and drops any that did not answer the previous ping. */
  heartbeatMs: intFromEnv("HEARTBEAT_MS", 15_000),
  /** Minimum gap between two accepted cursor updates from one client (~60 Hz cap). */
  minCursorIntervalMs: 15,
  /** Minimum gap between two comments from one client, against accidental double sends. */
  minCommentIntervalMs: 300,
  maxCommentLength: 500,
  /** Cursor updates are lossy: skip them for a client whose socket buffer is backed up. */
  maxBufferedBytes: 64 * 1024,
} as const;
