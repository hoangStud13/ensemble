import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual, type BinaryLike, type ScryptOptions } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { LoginInput, ProfilePatch, RegisterInput, Session, User } from "../../../shared/api";
import { HttpError } from "../http/errors";
import type { Storage } from "../storage/storage";
import type { Auth } from "./types";

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const MIN_PASSWORD = 8;
// scrypt hashes any length, but a huge password would still cost CPU for nothing.
const MAX_PASSWORD = 256;
const MAX_NAME = 40;
const MAX_EMAIL = 200;
const MAX_AVATAR = 2 ** 31 - 1;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const TOKEN = /^[A-Za-z0-9_-]{20,100}$/;

const SCRYPT_KEYLEN = 64;
const SCRYPT_PARAMS: ScryptOptions = { N: 16384, r: 8, p: 1 };

/**
 * Failed logins allowed per window. The tight limit is per client address and email, so a stranger
 * guessing passwords cannot lock the owner out from elsewhere; the per-email ceiling is high and only
 * stops a guess spread over many addresses.
 */
const THROTTLE_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILS_PER_IP_EMAIL = 8;
const MAX_FAILS_PER_EMAIL = 100;
const MAX_FAILS_PER_IP = 40;
const MAX_REGISTRATIONS_PER_IP = 20;
/** Expired sessions are dropped from memory at most this often. */
const SESSION_SWEEP_MS = 10 * 60 * 1000;

interface UserRecord {
  id: string;
  name: string;
  email: string;
  avatar?: number;
  createdAt: number;
  password: { salt: string; hash: string };
}

interface SessionRecord {
  userId: string;
  expiresAt: number;
}

function scrypt(password: BinaryLike, salt: BinaryLike): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCb(password, salt, SCRYPT_KEYLEN, SCRYPT_PARAMS, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

const sha256 = (value: string): string => createHash("sha256").update(value).digest("hex");

function publicUser(u: UserRecord): User {
  return u.avatar === undefined ? { id: u.id, name: u.name, email: u.email } : { id: u.id, name: u.name, email: u.email, avatar: u.avatar };
}

/** Collapsed, trimmed display name; throws when it is empty. */
export function cleanName(value: unknown): string {
  const name = typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, MAX_NAME) : "";
  if (!name) throw new HttpError(400, "Name fehlt.");
  return name;
}

function cleanEmail(value: unknown): string {
  const email = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (!email || email.length > MAX_EMAIL || !EMAIL.test(email)) throw new HttpError(400, "Bitte gib eine gültige E-Mail-Adresse an.");
  return email;
}

function cleanAvatar(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > MAX_AVATAR) throw new HttpError(400, "Ungültiger Avatar.");
  return value;
}

/** Counts failures per key in a fixed window; enough for one server process. */
class Throttle {
  private readonly hits = new Map<string, { count: number; resetAt: number }>();

  constructor(private readonly now: () => number) {}

  blocked(key: string, max: number): boolean {
    const entry = this.hits.get(key);
    return !!entry && entry.resetAt > this.now() && entry.count >= max;
  }

  hit(key: string): void {
    const now = this.now();
    const entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      // Drop stale entries once in a while so the map cannot grow without bound.
      if (this.hits.size > 10_000) for (const [k, e] of this.hits) if (e.resetAt <= now) this.hits.delete(k);
      this.hits.set(key, { count: 1, resetAt: now + THROTTLE_WINDOW_MS });
    } else {
      entry.count++;
    }
  }

  clear(key: string): void {
    this.hits.delete(key);
  }
}

export interface AuthServiceOptions {
  sessionTtlMs?: number;
  now?: () => number;
}

/**
 * Accounts and sessions on top of Storage:
 *   users/<id>.json                 the account, with salted scrypt hash of the password
 *   users/by-email/<sha256>.json    { id }, so an email maps to one account (case-insensitive)
 *   users/<id>/projects.json        ids of the projects the user is a member of
 *   sessions/<sha256 of token>.json { userId, expiresAt }: the token itself is never stored
 * Everything read once is kept in memory; this server runs as a single process.
 */
export class AuthService implements Auth {
  private readonly users = new Map<string, UserRecord>();
  private readonly emails = new Map<string, string>();
  private readonly sessions = new Map<string, SessionRecord>();
  private readonly projects = new Map<string, string[]>();
  /** Emails being registered right now: closes the gap between "is it free?" and "write it". */
  private readonly registering = new Set<string>();
  private readonly chains = new Map<string, Promise<unknown>>();
  private readonly failures: Throttle;
  private readonly registrations: Throttle;
  private readonly ttl: number;
  private readonly now: () => number;
  private dummyHash: Promise<Buffer> | null = null;
  private readonly endListeners = new Set<(sessionId: string) => void>();
  private lastSweep = 0;

  constructor(
    private readonly storage: Storage,
    options: AuthServiceOptions = {},
  ) {
    this.ttl = options.sessionTtlMs ?? SESSION_TTL_MS;
    this.now = options.now ?? Date.now;
    this.failures = new Throttle(this.now);
    this.registrations = new Throttle(this.now);
  }

  // ---------- accounts ----------

  async register(input: Partial<RegisterInput>, ip = ""): Promise<Session> {
    const name = cleanName(input.name);
    const email = cleanEmail(input.email);
    const password = typeof input.password === "string" ? input.password : "";
    if (password.length < MIN_PASSWORD) throw new HttpError(400, `Das Passwort braucht mindestens ${MIN_PASSWORD} Zeichen.`);
    if (password.length > MAX_PASSWORD) throw new HttpError(400, `Das Passwort darf höchstens ${MAX_PASSWORD} Zeichen haben.`);
    if (ip && this.registrations.blocked(`ip:${ip}`, MAX_REGISTRATIONS_PER_IP)) {
      throw new HttpError(429, "Zu viele Registrierungen. Bitte versuche es später erneut.");
    }

    const emailHash = sha256(email);
    if (this.registering.has(emailHash)) throw new HttpError(409, "Diese E-Mail-Adresse ist schon registriert.");
    this.registering.add(emailHash);
    try {
      if (await this.idByEmail(emailHash)) throw new HttpError(409, "Diese E-Mail-Adresse ist schon registriert.");
      const salt = randomBytes(16);
      const hash = await scrypt(password, salt);
      const user: UserRecord = {
        id: randomBytes(12).toString("hex"),
        name,
        email,
        createdAt: this.now(),
        password: { salt: salt.toString("base64"), hash: hash.toString("base64") },
      };
      // The account first, then the email pointer: the pointer never leads nowhere.
      await this.storage.put(`users/${user.id}.json`, JSON.stringify(user, null, 2));
      await this.storage.put(`users/by-email/${emailHash}.json`, JSON.stringify({ id: user.id }));
      this.users.set(user.id, user);
      this.emails.set(emailHash, user.id);
      if (ip) this.registrations.hit(`ip:${ip}`);
      return { token: await this.createSession(user.id), user: publicUser(user) };
    } finally {
      this.registering.delete(emailHash);
    }
  }

  async login(input: Partial<LoginInput>, ip = ""): Promise<Session> {
    const email = typeof input.email === "string" ? input.email.trim().toLowerCase() : "";
    const password = typeof input.password === "string" ? input.password : "";
    if (!email || !password) throw new HttpError(400, "E-Mail und Passwort fehlen.");
    const emailHash = sha256(email);
    const emailKey = `email:${emailHash}`;
    const pairKey = `pair:${ip}:${emailHash}`;
    const ipKey = `ip:${ip}`;
    if (
      this.failures.blocked(pairKey, MAX_FAILS_PER_IP_EMAIL) ||
      this.failures.blocked(emailKey, MAX_FAILS_PER_EMAIL) ||
      (ip && this.failures.blocked(ipKey, MAX_FAILS_PER_IP))
    ) {
      throw new HttpError(429, "Zu viele Fehlversuche. Bitte versuche es in einigen Minuten erneut.");
    }

    const id = email.length <= MAX_EMAIL ? await this.idByEmail(sha256(email)) : null;
    const user = id ? await this.loadUser(id) : null;
    const ok = await this.checkPassword(user, password.slice(0, MAX_PASSWORD + 1));
    if (!user || !ok) {
      this.failures.hit(pairKey);
      this.failures.hit(emailKey);
      if (ip) this.failures.hit(ipKey);
      throw new HttpError(401, "E-Mail oder Passwort ist falsch.");
    }
    this.failures.clear(pairKey);
    return { token: await this.createSession(user.id), user: publicUser(user) };
  }

  /** Same work with or without an account, so the response time does not tell which emails exist. */
  private async checkPassword(user: UserRecord | null, password: string): Promise<boolean> {
    if (password.length > MAX_PASSWORD) return false;
    if (!user) {
      this.dummyHash ??= scrypt("dummy-password", randomBytes(16));
      const expected = await this.dummyHash;
      const actual = await scrypt(password, randomBytes(16));
      timingSafeEqual(actual, expected);
      return false;
    }
    const expected = Buffer.from(user.password.hash, "base64");
    const actual = await scrypt(password, Buffer.from(user.password.salt, "base64"));
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }

  async logout(token: string | null): Promise<void> {
    if (!token || !TOKEN.test(token)) return;
    const hash = sha256(token);
    this.sessions.delete(hash);
    await this.storage.remove(`sessions/${hash}.json`);
    for (const listener of this.endListeners) {
      try {
        listener(hash);
      } catch (err) {
        console.error("session end listener failed:", (err as Error).message);
      }
    }
  }

  async getUser(id: string): Promise<User | null> {
    const user = await this.loadUser(id);
    return user ? publicUser(user) : null;
  }

  async updateProfile(userId: string, patch: Partial<ProfilePatch>): Promise<User> {
    return this.serial(`user:${userId}`, async () => {
      const user = await this.loadUser(userId);
      if (!user) throw new HttpError(401, "Bitte melde dich an.");
      const next: UserRecord = { ...user };
      if (patch.name !== undefined) next.name = cleanName(patch.name);
      if (patch.avatar !== undefined) {
        const avatar = cleanAvatar(patch.avatar);
        if (avatar === undefined) delete next.avatar;
        else next.avatar = avatar;
      }
      await this.storage.put(`users/${userId}.json`, JSON.stringify(next, null, 2));
      this.users.set(userId, next);
      return publicUser(next);
    });
  }

  private async idByEmail(emailHash: string): Promise<string | null> {
    const cached = this.emails.get(emailHash);
    if (cached) return cached;
    const raw = await this.storage.get(`users/by-email/${emailHash}.json`);
    if (!raw) return null;
    const { id } = JSON.parse(raw.toString("utf8")) as { id: string };
    this.emails.set(emailHash, id);
    return id;
  }

  private async loadUser(id: string): Promise<UserRecord | null> {
    const cached = this.users.get(id);
    if (cached) return cached;
    if (!/^[a-f0-9]{8,64}$/.test(id)) return null;
    const raw = await this.storage.get(`users/${id}.json`);
    if (!raw) return null;
    const user = JSON.parse(raw.toString("utf8")) as UserRecord;
    this.users.set(id, user);
    return user;
  }

  // ---------- sessions ----------

  private async createSession(userId: string): Promise<string> {
    const token = randomBytes(32).toString("base64url");
    const hash = sha256(token);
    const session: SessionRecord = { userId, expiresAt: this.now() + this.ttl };
    await this.storage.put(`sessions/${hash}.json`, JSON.stringify(session));
    this.sessions.set(hash, session);
    return token;
  }

  /** The session behind a token hash, or null when it is unknown or expired. */
  private async sessionByHash(hash: string): Promise<SessionRecord | null> {
    this.sweepSessions();
    let session = this.sessions.get(hash);
    if (!session) {
      const raw = await this.storage.get(`sessions/${hash}.json`);
      if (!raw) return null;
      session = JSON.parse(raw.toString("utf8")) as SessionRecord;
      this.sessions.set(hash, session);
    }
    if (session.expiresAt <= this.now()) {
      this.sessions.delete(hash);
      await this.storage.remove(`sessions/${hash}.json`).catch(() => undefined);
      return null;
    }
    return session;
  }

  /** Drops expired sessions from memory once in a while, so the map does not grow with every login ever made. */
  private sweepSessions(): void {
    const now = this.now();
    if (now - this.lastSweep < SESSION_SWEEP_MS) return;
    this.lastSweep = now;
    this.pruneSessions();
  }

  /** Removes expired sessions from memory; returns how many. Their files are removed when they are next used. */
  pruneSessions(): number {
    const now = this.now();
    let removed = 0;
    for (const [hash, s] of this.sessions) {
      if (s.expiresAt <= now) {
        this.sessions.delete(hash);
        removed++;
      }
    }
    return removed;
  }

  /** Sessions held in memory (for tests and monitoring). */
  get cachedSessions(): number {
    return this.sessions.size;
  }

  /** The user a token belongs to, or null when it is unknown or expired. */
  async userByToken(token: string | null): Promise<User | null> {
    return (await this.sessionByToken(token))?.user ?? null;
  }

  private async sessionByToken(token: string | null): Promise<{ user: User; sessionId: string } | null> {
    if (!token || !TOKEN.test(token)) return null;
    const hash = sha256(token);
    const session = await this.sessionByHash(hash);
    if (!session) return null;
    const user = await this.getUser(session.userId);
    return user ? { user, sessionId: hash } : null;
  }

  async userFromRequest(req: IncomingMessage, url: URL): Promise<User | null> {
    return this.userByToken(tokenFromRequest(req, url));
  }

  async requireUser(req: IncomingMessage, url: URL): Promise<User> {
    return (await this.requireSession(req, url)).user;
  }

  async requireSession(req: IncomingMessage, url: URL): Promise<{ user: User; sessionId: string }> {
    const session = await this.sessionByToken(tokenFromRequest(req, url));
    if (!session) throw new HttpError(401, "Bitte melde dich an.");
    return session;
  }

  async sessionValid(sessionId: string): Promise<boolean> {
    if (!/^[a-f0-9]{64}$/.test(sessionId)) return false;
    return (await this.sessionByHash(sessionId)) !== null;
  }

  onSessionEnd(listener: (sessionId: string) => void): () => void {
    this.endListeners.add(listener);
    return () => this.endListeners.delete(listener);
  }

  // ---------- per-user project index ----------

  async projectIds(userId: string): Promise<string[]> {
    const cached = this.projects.get(userId);
    if (cached) return [...cached];
    const raw = await this.storage.get(`users/${userId}/projects.json`);
    const ids = raw ? (JSON.parse(raw.toString("utf8")) as string[]) : [];
    this.projects.set(userId, ids);
    return [...ids];
  }

  /** Adds a project to the user's list; does nothing when it is already there. */
  async addProject(userId: string, projectId: string): Promise<void> {
    await this.serial(`projects:${userId}`, async () => {
      const ids = await this.projectIds(userId);
      if (ids.includes(projectId)) return;
      const next = [...ids, projectId];
      await this.storage.put(`users/${userId}/projects.json`, JSON.stringify(next));
      this.projects.set(userId, next);
    });
  }

  /** Runs read-modify-write steps on the same key one after another. */
  private serial<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.chains.get(key) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    const tail = next.then(
      () => undefined,
      () => undefined,
    );
    this.chains.set(key, tail);
    void tail.then(() => {
      if (this.chains.get(key) === tail) this.chains.delete(key);
    });
    return next;
  }
}

/**
 * Session token from `Authorization: Bearer`, and only from there: a token in the URL would end up
 * in access logs and browser history. Event streams use stream tickets (build/api.ts).
 */
export function tokenFromRequest(req: IncomingMessage, _url?: URL): string | null {
  const header = req.headers.authorization;
  if (typeof header === "string") {
    const match = /^Bearer\s+(\S+)$/i.exec(header.trim());
    if (match) return match[1];
  }
  return null;
}
