import Anthropic from "@anthropic-ai/sdk";

/**
 * The one place that talks to a language model. An agent turn is "system prompt in, text out";
 * everything else (roles, format, files) is handled by the runner, so the endpoint is replaceable.
 */
export interface AiClient {
  readonly label: string;
  complete(system: string, user: string, opts?: AiCallOptions): Promise<string>;
}

/** Per-call overrides; a role can pick its own model. */
export interface AiCallOptions {
  model?: string;
}

/**
 * A failure whose message is written for the people in the project (German, no internals).
 * Only these messages are shown in the app; anything else is logged and replaced by a generic text.
 */
export class AgentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AgentError";
  }
}

/** Fast by default; AI_MODEL picks a larger one (e.g. claude-opus-5-5) when quality matters more than speed. */
const CLAUDE_DEFAULT_MODEL = "claude-haiku-5-5";

/** Claude through the official SDK. Credentials come from the environment (ANTHROPIC_API_KEY). */
class ClaudeClient implements AiClient {
  private readonly client = new Anthropic();
  readonly label: string;

  constructor(private readonly model: string) {
    this.label = `Claude (${model})`;
  }

  async complete(system: string, user: string, opts?: AiCallOptions): Promise<string> {
    // Streaming, because a turn returns whole site files and can run for minutes.
    const model = opts?.model ?? this.model;
    // Haiku is the fast default: no thinking and low effort, so tickets and pages appear within
    // seconds. Larger models think adaptively and get the server-side fallback for declined
    // requests, which Haiku does not support.
    const fast = model.startsWith("claude-haiku");
    const stream = this.client.beta.messages.stream({
      model,
      max_tokens: fast ? 16000 : 64000,
      system,
      messages: [{ role: "user", content: user }],
      ...(fast
        ? { thinking: { type: "disabled" as const }, output_config: { effort: "low" as const } }
        : {
            thinking: { type: "adaptive" as const },
            output_config: { effort: "medium" as const },
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default" as const,
          }),
    });
    const message = await stream.finalMessage();

    if (message.stop_reason === "refusal") throw new AgentError("Das Modell hat die Anfrage abgelehnt.");
    const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    if (message.stop_reason === "max_tokens") throw new AgentError("Die Antwort des Modells war zu lang und wurde abgeschnitten.");
    if (!text.trim()) throw new AgentError("Das Modell hat keine Antwort geliefert.");
    return text;
  }
}

export type GrokErrorKind = "auth" | "rate" | "model" | "timeout" | "network" | "server" | "request" | "empty" | "length";

/** Failure of the xAI endpoint. The message is German and never contains the API key. */
export class GrokError extends AgentError {
  constructor(
    readonly kind: GrokErrorKind,
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "GrokError";
  }
}

export interface GrokOptions {
  apiKey: string;
  model: string;
  baseUrl: string;
  /** Longest silence between two chunks of the streamed answer (and before the first one). */
  timeoutMs?: number;
  /** Upper bound for one whole answer; a turn returns full site files and can take minutes. */
  totalTimeoutMs?: number;
  /** Extra attempts after the first one (429, 5xx, network), only while nothing was streamed yet. */
  retries?: number;
  /** Base backoff, doubled per attempt. */
  retryDelayMs?: number;
}

const GROK_MAX_OUTPUT_TOKENS = 64000;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

interface GrokChunk {
  choices?: { delta?: { content?: string | null }; finish_reason?: string | null }[];
  error?: { message?: string } | string;
}

/**
 * Grok through the OpenAI-compatible chat completions endpoint of xAI (plain fetch, no SDK).
 * The answer is streamed: a long turn never runs into one big request timeout, and a connection
 * that stops delivering is noticed after `timeoutMs` instead of after the whole answer.
 */
export class GrokClient implements AiClient {
  readonly label: string;
  private readonly idleMs: number;
  private readonly totalMs: number;
  private readonly retries: number;
  private readonly retryDelayMs: number;

  constructor(private readonly opts: GrokOptions) {
    this.label = `Grok (${opts.model})`;
    this.idleMs = opts.timeoutMs ?? 5 * 60_000;
    this.totalMs = opts.totalTimeoutMs ?? 20 * 60_000;
    this.retries = opts.retries ?? 2;
    this.retryDelayMs = opts.retryDelayMs ?? 1500;
  }

  async complete(system: string, user: string, call?: AiCallOptions): Promise<string> {
    const url = `${this.opts.baseUrl.replace(/\/+$/, "")}/chat/completions`;
    const model = call?.model ?? this.opts.model;
    const body = JSON.stringify({
      model,
      stream: true,
      // max_completion_tokens: max_tokens is deprecated in the xAI reference.
      max_completion_tokens: GROK_MAX_OUTPUT_TOKENS,
      messages: [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
    });

    let lastError: GrokError | null = null;
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      if (attempt > 0) await sleep(this.retryDelayMs * 2 ** (attempt - 1));
      const progress = { started: false };
      try {
        return await this.once(url, body, model, progress);
      } catch (err) {
        if (!(err instanceof GrokError)) throw err;
        lastError = err;
        // Output already streamed is paid for: a retry would pay for the whole answer again.
        if (progress.started) throw err;
        const retryable = err.kind === "rate" || err.kind === "server" || err.kind === "network";
        if (!retryable) throw err;
      }
    }
    throw lastError!;
  }

  private async once(url: string, body: string, model: string, progress: { started: boolean }): Promise<string> {
    const ctrl = new AbortController();
    const stop: { reason: "idle" | "total" | null } = { reason: null };
    let idle: NodeJS.Timeout | undefined;
    const arm = () => {
      clearTimeout(idle);
      idle = setTimeout(() => {
        stop.reason = "idle";
        ctrl.abort();
      }, this.idleMs);
    };
    const total = setTimeout(() => {
      stop.reason = "total";
      ctrl.abort();
    }, this.totalMs);
    arm();

    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream", Authorization: `Bearer ${this.opts.apiKey}` },
        body,
        signal: ctrl.signal,
      });
      if (!res.ok) throw await this.httpError(res, model);
      if (!res.body) throw new GrokError("server", "Grok hat eine unlesbare Antwort geliefert.", res.status);

      const out: { text: string; finish: string | null; done: boolean } = { text: "", finish: null, done: false };
      const handle = (raw: string) => {
        const line = raw.replace(/\r$/, "");
        if (!line.startsWith("data:")) return;
        const data = line.slice(5).trim();
        if (!data) return;
        if (data === "[DONE]") {
          out.done = true;
          return;
        }
        let chunk: GrokChunk;
        try {
          chunk = JSON.parse(data) as GrokChunk;
        } catch {
          throw new GrokError("server", "Grok hat eine unlesbare Antwort geliefert.", res.status);
        }
        if (chunk.error) {
          const detail = typeof chunk.error === "string" ? chunk.error : (chunk.error.message ?? "");
          throw new GrokError("server", `Grok hat die Antwort abgebrochen: ${this.redact(detail)}`.trim(), res.status);
        }
        const choice = chunk.choices?.[0];
        const piece = choice?.delta?.content;
        if (typeof piece === "string" && piece) {
          out.text += piece;
          progress.started = true;
        }
        if (choice?.finish_reason) out.finish = choice.finish_reason;
      };

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done: end, value } = await reader.read();
        if (end) break;
        arm();
        buffer += decoder.decode(value, { stream: true });
        let nl: number;
        while ((nl = buffer.indexOf("\n")) >= 0) {
          handle(buffer.slice(0, nl));
          buffer = buffer.slice(nl + 1);
        }
      }
      buffer += decoder.decode();
      if (buffer) handle(buffer);

      if (out.finish === "length") throw new GrokError("length", "Die Antwort von Grok war zu lang und wurde abgeschnitten.");
      if (!out.finish && !out.done) throw new GrokError("network", "Die Verbindung zu Grok ist mitten in der Antwort abgebrochen.");
      if (!out.text.trim()) throw new GrokError("empty", "Grok hat keine Antwort geliefert.");
      return out.text;
    } catch (err) {
      if (err instanceof GrokError) throw err;
      if (stop.reason === "idle") throw new GrokError("timeout", "Zeitüberschreitung: Grok hat zu lange nichts geliefert.");
      if (stop.reason === "total") throw new GrokError("timeout", "Zeitüberschreitung: Die Antwort von Grok hat zu lange gedauert.");
      throw new GrokError("network", "Keine Verbindung zum Grok-Endpunkt (xAI).");
    } finally {
      clearTimeout(idle);
      clearTimeout(total);
    }
  }

  /** Never echo the key, even if the server quotes it back. */
  private redact(detail: string): string {
    return detail.split(this.opts.apiKey).join("***").replace(/\s+/g, " ").slice(0, 300);
  }

  private async httpError(res: Response, model: string): Promise<GrokError> {
    let detail = "";
    try {
      const raw = await res.text();
      try {
        const j = JSON.parse(raw) as { error?: { message?: string } | string };
        detail = typeof j.error === "string" ? j.error : (j.error?.message ?? "");
      } catch {
        detail = raw;
      }
    } catch {
      /* body unreadable, the status alone is enough */
    }
    detail = this.redact(detail);
    const s = res.status;
    if (s === 401 || s === 403) return new GrokError("auth", "Der xAI-API-Schlüssel (XAI_API_KEY) ist ungültig oder hat keine Berechtigung.", s);
    if (s === 429) return new GrokError("rate", "Grok ist gerade ausgelastet oder das Limit ist erreicht (Rate Limit).", s);
    // The model of this call, which may come from a role file instead of XAI_MODEL.
    if (s === 404) return new GrokError("model", `Das Grok-Modell "${model}" ist unbekannt (XAI_MODEL bzw. model in der Rollendatei prüfen).`, s);
    if (s >= 500) return new GrokError("server", `Fehler beim Grok-Endpunkt (${s}).`, s);
    if (s === 400 && /model/i.test(detail)) return new GrokError("model", `Das Grok-Modell "${model}" wird nicht akzeptiert: ${detail}`, s);
    return new GrokError("request", `Grok hat die Anfrage abgelehnt (${s}): ${detail}`, s);
  }
}

/**
 * Tries the primary endpoint and, when it fails for any reason (bad key, outage, rate limit,
 * timeout), runs the same turn on the second one, so a run does not die with one provider.
 */
export class FallbackClient implements AiClient {
  readonly label: string;

  constructor(
    private readonly primary: AiClient,
    private readonly fallback: AiClient,
  ) {
    this.label = `${primary.label}, Ersatz: ${fallback.label}`;
  }

  async complete(system: string, user: string, opts?: AiCallOptions): Promise<string> {
    try {
      return await this.primary.complete(system, user, opts);
    } catch (first) {
      console.warn(`${this.primary.label} failed, using ${this.fallback.label}:`, describeAiError(first) ?? first);
      try {
        // The model override of a role names a model of the primary endpoint, so it is not passed on.
        return await this.fallback.complete(system, user);
      } catch (second) {
        console.error(`${this.fallback.label} failed as well:`, second);
        const why = (err: unknown) => describeAiError(err) ?? "interner Fehler";
        throw new AgentError(`Beide KI-Endpunkte sind ausgefallen. ${this.primary.label}: ${why(first)} ${this.fallback.label}: ${why(second)}`);
      }
    }
  }
}

/**
 * Picks the endpoint. AI_PROVIDER=grok|claude|none forces it; otherwise XAI_API_KEY wins (project target),
 * then Anthropic credentials. Null means no endpoint: the runner plays its built-in demo run.
 */
export function createAiClient(): AiClient | null {
  const env = process.env;
  const hasClaude = Boolean(env.ANTHROPIC_API_KEY || env.ANTHROPIC_AUTH_TOKEN);
  const forced = env.AI_PROVIDER?.trim().toLowerCase();
  const provider =
    forced === "grok" || forced === "claude" || forced === "none" ? forced : env.XAI_API_KEY ? "grok" : hasClaude ? "claude" : "none";

  if (provider === "grok") {
    if (!env.XAI_API_KEY) return null;
    const grok = new GrokClient({
      apiKey: env.XAI_API_KEY,
      model: env.XAI_MODEL || "grok-4.7",
      baseUrl: env.XAI_BASE_URL || "https://api.x.ai/v1",
    });
    // With Anthropic credentials next to the Grok key, Claude takes over when Grok fails.
    // AI_PROVIDER=grok means Grok only.
    return hasClaude && forced !== "grok" ? new FallbackClient(grok, new ClaudeClient(env.AI_MODEL || CLAUDE_DEFAULT_MODEL)) : grok;
  }
  if (provider === "claude") {
    if (!hasClaude) return null;
    return new ClaudeClient(env.AI_MODEL || CLAUDE_DEFAULT_MODEL);
  }
  return null;
}

/**
 * The German message of an AI or agent failure that may be shown to the people in the project,
 * or null for anything else (storage, file system, bugs), whose text can contain internals.
 */
export function describeAiError(err: unknown): string | null {
  if (err instanceof AgentError) return err.message;
  if (err instanceof Anthropic.AuthenticationError) return "Der API-Schlüssel für die KI ist ungültig.";
  if (err instanceof Anthropic.RateLimitError) return "Die KI ist gerade ausgelastet (Rate Limit). Bitte gleich noch einmal starten.";
  if (err instanceof Anthropic.APIConnectionError) return "Keine Verbindung zum KI-Endpunkt.";
  if (err instanceof Anthropic.APIError) return `Fehler vom KI-Endpunkt (${err.status ?? "?"}).`;
  return null;
}

/** Shown instead of the text of an internal error; the real error goes to the server log. */
export const INTERNAL_RUN_ERROR = "Ein interner Fehler hat den Lauf gestoppt. Bitte noch einmal starten; Details stehen im Server-Log.";
