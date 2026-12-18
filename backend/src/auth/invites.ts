import { randomBytes } from "node:crypto";
import type { Storage } from "../storage/storage";

const TOKEN = /^[A-Za-z0-9_-]{16,64}$/;

export interface InviteRecord {
  token: string;
  projectId: string;
  /** User id and display name of the member who created the link */
  createdBy: string;
  createdByName: string;
  createdAt: number;
}

export function isInviteToken(token: string): boolean {
  return TOKEN.test(token);
}

/**
 * One join link per project, created by the first member who asks and reused afterwards:
 *   invites/<token>.json         the invite
 *   projects/<id>/invite.json    { token }, so the project finds its link again
 */
export class InviteService {
  private readonly byToken = new Map<string, InviteRecord>();
  private readonly byProject = new Map<string, string>();
  /** Two members asking at once must still end up with the same link. */
  private readonly pending = new Map<string, Promise<InviteRecord>>();

  constructor(
    private readonly storage: Storage,
    private readonly now: () => number = Date.now,
  ) {}

  /** The project's invite; created on the first call. */
  forProject(projectId: string, by: { id: string; name: string }): Promise<InviteRecord> {
    let pending = this.pending.get(projectId);
    if (!pending) {
      pending = this.getOrCreate(projectId, by).finally(() => this.pending.delete(projectId));
      this.pending.set(projectId, pending);
    }
    return pending;
  }

  private async getOrCreate(projectId: string, by: { id: string; name: string }): Promise<InviteRecord> {
    const existing = await this.tokenOf(projectId);
    if (existing) {
      const invite = await this.resolve(existing);
      if (invite && invite.projectId === projectId) return invite;
    }
    const invite: InviteRecord = {
      token: randomBytes(18).toString("base64url"),
      projectId,
      createdBy: by.id,
      createdByName: by.name,
      createdAt: this.now(),
    };
    await this.storage.put(`invites/${invite.token}.json`, JSON.stringify(invite, null, 2));
    await this.storage.put(`projects/${projectId}/invite.json`, JSON.stringify({ token: invite.token }));
    this.byToken.set(invite.token, invite);
    this.byProject.set(projectId, invite.token);
    return invite;
  }

  private async tokenOf(projectId: string): Promise<string | null> {
    const cached = this.byProject.get(projectId);
    if (cached) return cached;
    const raw = await this.storage.get(`projects/${projectId}/invite.json`);
    if (!raw) return null;
    const { token } = JSON.parse(raw.toString("utf8")) as { token: string };
    this.byProject.set(projectId, token);
    return token;
  }

  /** The invite behind a token, or null when there is none. */
  async resolve(token: string): Promise<InviteRecord | null> {
    if (!isInviteToken(token)) return null;
    const cached = this.byToken.get(token);
    if (cached) return cached;
    const raw = await this.storage.get(`invites/${token}.json`);
    if (!raw) return null;
    const invite = JSON.parse(raw.toString("utf8")) as InviteRecord;
    this.byToken.set(token, invite);
    return invite;
  }
}
