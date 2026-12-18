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
  /** Role definitions (markdown), relative to the process working directory. */
  agentsDir: process.env.AGENTS_DIR ?? "agents",
  /** Set S3_BUCKET to keep project data in S3 instead of dataDir. */
  s3Bucket: process.env.S3_BUCKET || undefined,
  /** Optional folder in the bucket, so one bucket can hold several environments. */
  s3Prefix: process.env.S3_PREFIX || undefined,
  awsRegion: process.env.AWS_REGION ?? "eu-north-1",
} as const;
