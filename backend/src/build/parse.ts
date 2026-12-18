import type { BuildRole } from "../../../shared/build";

/**
 * What one agent turn may contain. Agents answer in plain blocks instead of JSON, because whole
 * HTML and JavaScript files inside JSON strings break easily:
 *
 *   === MESSAGE frontend ===
 *   Bitte die Startseite zuerst.
 *   === TASK frontend ===
 *   Startseite mit Navigation bauen
 *   === BRAIN Anforderungen ===
 *   - ...
 *   === FILE index.html ===
 *   <!doctype html> ...
 *   === REPORT ===
 *   Alle Seiten geprüft ...
 *   === END ===
 */
export interface AgentOutput {
  messages: { to: BuildRole | "team"; text: string }[];
  tasks: { role: BuildRole; title: string }[];
  brain: { title: string; content: string }[];
  files: { path: string; content: string }[];
  report: string | null;
}

const HEADER = /^===\s*(MESSAGE|TASK|BRAIN|FILE|REPORT|END)\b[ \t]*(.*?)[ \t]*===\s*$/i;
const ROLES = new Set<string>(["pm", "frontend", "backend", "qa"]);

/** Site files: plain relative paths of a few static types. Everything else is dropped. */
const SITE_PATH = /^[a-z0-9][a-z0-9_./-]{0,79}\.(html|css|js|json|svg|txt)$/;
export const MAX_SITE_FILE_BYTES = 300_000;
export const MAX_SITE_FILES = 30;

export function isSitePath(path: string): boolean {
  return SITE_PATH.test(path) && !path.includes("..") && !path.includes("//");
}

function role(arg: string): BuildRole | null {
  const r = arg.trim().toLowerCase().replace(/[^a-z]/g, "");
  return ROLES.has(r) ? (r as BuildRole) : null;
}

/** Models like to wrap files in a code fence; the fence is not part of the file. */
function unfence(text: string): string {
  const m = /^```[a-zA-Z0-9]*\n([\s\S]*?)\n```\s*$/.exec(text.trim());
  return m ? m[1]! : text;
}

export function parseAgentOutput(text: string): AgentOutput {
  const out: AgentOutput = { messages: [], tasks: [], brain: [], files: [], report: null };
  let kind: string | null = null;
  let arg = "";
  let body: string[] = [];

  const flush = () => {
    if (!kind) return;
    const content = body.join("\n").replace(/^\n+|\s+$/g, "");
    if (kind === "MESSAGE" && content) {
      out.messages.push({ to: role(arg) ?? "team", text: content.slice(0, 600) });
    } else if (kind === "TASK") {
      const r = role(arg);
      // One task per line, so a planner can list several under one header.
      if (r) for (const line of content.split("\n")) {
        const title = line.replace(/^[-*\d.)\s]+/, "").trim();
        if (title) out.tasks.push({ role: r, title: title.slice(0, 140) });
      }
    } else if (kind === "BRAIN" && content && arg) {
      out.brain.push({ title: arg.slice(0, 80), content });
    } else if (kind === "FILE") {
      const path = arg.trim().replace(/^\.?\//, "").toLowerCase();
      const file = unfence(content);
      if (isSitePath(path) && file && Buffer.byteLength(file) <= MAX_SITE_FILE_BYTES) {
        out.files = [...out.files.filter((f) => f.path !== path), { path, content: file + "\n" }];
      }
    } else if (kind === "REPORT" && content) {
      out.report = content;
    }
  };

  for (const line of text.split(/\r?\n/)) {
    const m = HEADER.exec(line);
    if (m) {
      flush();
      kind = m[1]!.toUpperCase();
      arg = m[2] ?? "";
      body = [];
      if (kind === "END") kind = null;
    } else if (kind) {
      body.push(line);
    }
  }
  flush();
  out.files = out.files.slice(0, MAX_SITE_FILES);
  return out;
}
