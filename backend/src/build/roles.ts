import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { BuildRole } from "../../../shared/build";

/**
 * The agent roles are configured as markdown files (backend/agents/<role>.md): a small frontmatter
 * with role, default name and optional model, then the German system prompt of that role.
 * People can adjust a role without touching code; the runner adds the output format and site rules.
 */
export interface RoleDefinition {
  role: BuildRole;
  /** Default display name of this role's agent in the standard team */
  name: string;
  /** Preferred model, if the AI client supports choosing one per role */
  model?: string;
  prompt: string;
}

export type RoleSet = Record<BuildRole, RoleDefinition>;

export const ROLE_ORDER: BuildRole[] = ["pm", "frontend", "backend", "qa"];
export const ROLE_LABEL: Record<BuildRole, string> = { pm: "PM", frontend: "Frontend", backend: "Backend", qa: "QA" };

/** Folder name of the role files, relative to the process cwd (backend/ in development, next to server.js when bundled). */
export const DEFAULT_AGENTS_DIR = "agents";

/** Where the role files are read from: env AGENTS_DIR, else ./agents of the process cwd. */
export function agentsDir(): string {
  return resolve(process.env.AGENTS_DIR ?? DEFAULT_AGENTS_DIR);
}

export function parseRoleFile(text: string, file: string): RoleDefinition {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) throw new Error(`Agentenrolle ${file}: Frontmatter (--- … ---) fehlt.`);
  const meta: Record<string, string> = {};
  for (const line of m[1]!.split(/\r?\n/)) {
    const kv = /^\s*([a-zA-Z]+)\s*:\s*(.*?)\s*$/.exec(line);
    if (kv) meta[kv[1]!.toLowerCase()] = kv[2]!.replace(/^["']|["']$/g, "");
  }
  const role = meta.role as BuildRole;
  if (!ROLE_ORDER.includes(role)) throw new Error(`Agentenrolle ${file}: "role" muss pm, frontend, backend oder qa sein.`);
  const prompt = m[2]!.trim();
  if (!prompt) throw new Error(`Agentenrolle ${file}: der Prompt ist leer.`);
  return { role, name: meta.name || ROLE_LABEL[role], model: meta.model || undefined, prompt };
}

/** Reads all four role files. Throws with a clear message when one is missing or broken. */
export function loadRoles(dir: string = agentsDir()): RoleSet {
  const out = {} as RoleSet;
  for (const role of ROLE_ORDER) {
    const file = join(dir, `${role}.md`);
    let text: string;
    try {
      text = readFileSync(file, "utf8");
    } catch {
      throw new Error(`Agentenrolle "${role}" fehlt: ${file} nicht gefunden (Ordner über AGENTS_DIR einstellbar).`);
    }
    const def = parseRoleFile(text, file);
    if (def.role !== role) throw new Error(`Agentenrolle ${file}: enthält role "${def.role}", erwartet "${role}".`);
    out[role] = def;
  }
  return out;
}
