import Anthropic from "@anthropic-ai/sdk";

/**
 * The one place that talks to a language model. An agent turn is "system prompt in, text out";
 * everything else (roles, format, files) is handled by the runner, so the endpoint is replaceable.
 */
export interface AiClient {
  readonly label: string;
  complete(system: string, user: string): Promise<string>;
}

/** Claude through the official SDK. Credentials come from the environment (ANTHROPIC_API_KEY). */
class ClaudeClient implements AiClient {
  private readonly client = new Anthropic();
  readonly label: string;

  constructor(private readonly model: string) {
    this.label = model;
  }

  async complete(system: string, user: string): Promise<string> {
    // Streaming, because a turn returns whole site files and can run for minutes.
    const stream = this.client.beta.messages.stream({
      model: this.model,
      max_tokens: 64000,
      thinking: { type: "adaptive" },
      output_config: { effort: "medium" },
      // If the model declines a request, the API retries it on a fallback model in the same call.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system,
      messages: [{ role: "user", content: user }],
    });
    const message = await stream.finalMessage();

    if (message.stop_reason === "refusal") throw new Error("Das Modell hat die Anfrage abgelehnt.");
    const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    if (message.stop_reason === "max_tokens") throw new Error("Die Antwort des Modells war zu lang und wurde abgeschnitten.");
    if (!text.trim()) throw new Error("Das Modell hat keine Antwort geliefert.");
    return text;
  }
}

/** Returns null when no AI endpoint is configured; the runner then plays its built-in demo run. */
export function createAiClient(): AiClient | null {
  if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) return null;
  return new ClaudeClient(process.env.AI_MODEL ?? "claude-opus-5-5");
}

export function describeAiError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) return "Der API-Schlüssel für die KI ist ungültig.";
  if (err instanceof Anthropic.RateLimitError) return "Die KI ist gerade ausgelastet (Rate Limit). Bitte gleich noch einmal starten.";
  if (err instanceof Anthropic.APIConnectionError) return "Keine Verbindung zum KI-Endpunkt.";
  if (err instanceof Anthropic.APIError) return `Fehler vom KI-Endpunkt (${err.status ?? "?"}): ${err.message}`;
  return err instanceof Error ? err.message : String(err);
}
