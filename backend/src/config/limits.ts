// Every per-project and per-user limit of the API in one place. They keep storage, memory and
// paid AI calls bounded; all are generous for a demo team. README.md lists them as well.

export const LIMITS = {
  /** Request body of POST /api/projects (carries the context documents) */
  projectBodyBytes: 2 * 1024 * 1024,
  /** Request body of every other project route */
  bodyBytes: 1024 * 1024,

  /** Projects one user may create within one hour (each one starts a planning call) */
  projectsPerUserPerHour: 10,
  /** Projects one user may own in total */
  projectsPerUser: 50,

  tickets: 200,
  uploads: 40,
  brainDocs: 200,

  /** Questions about the built site: only one waits for its answer at a time (one AI call each) */
  openQuestions: 1,
  questions: 100,
  feedback: 200,
  /** Characters of one question, one note (feedback) or one approval text */
  textChars: 1000,

  /** Approvals are never trimmed; this only stops a runaway client */
  approvals: 500,

  /** Built site versions kept under history/ */
  historyVersions: 10,
} as const;
