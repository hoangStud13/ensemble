import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { AgentError, FallbackClient, GrokClient, GrokError, createAiClient, describeAiError } from "../src/build/ai.js";

const realFetch = globalThis.fetch;
const ENV_KEYS = ["XAI_API_KEY", "XAI_MODEL", "XAI_BASE_URL", "ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "AI_PROVIDER", "AI_MODEL"];
const savedEnv: Record<string, string | undefined> = {};

interface Call {
  url: string;
  init: RequestInit;
}
let calls: Call[] = [];

type Reply = Response | Error | ((signal: AbortSignal | undefined) => Response);

function stub(...responses: Reply[]) {
  calls = [];
  globalThis.fetch = (async (url: unknown, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    const next = responses.shift();
    if (!next) throw new Error("unexpected extra fetch");
    if (next instanceof Error) throw next;
    if (typeof next === "function") return next(init?.signal ?? undefined);
    return next;
  }) as typeof fetch;
}
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
/** One SSE line per chunk object, the way chat/completions streams. */
const sse = (chunks: unknown[], done = true) => chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join("") + (done ? "data: [DONE]\n\n" : "");
const delta = (content: string, finish: string | null = null) => ({ choices: [{ delta: { content }, finish_reason: finish }] });
/** A streamed body delivered in the given raw pieces (split anywhere, also inside a line). */
const streamed = (pieces: string[], opts: { failAfter?: boolean; hang?: boolean } = {}) => (signal: AbortSignal | undefined) =>
  new Response(
    new ReadableStream<Uint8Array>({
      // pull, not start: an error raised right away would drop the pieces still queued.
      i: 0,
      pull(ctrl) {
        const self = this as unknown as { i: number };
        if (self.i < pieces.length) {
          ctrl.enqueue(new TextEncoder().encode(pieces[self.i++]!));
          return;
        }
        if (opts.failAfter) return ctrl.error(new TypeError("terminated"));
        if (!opts.hang) return ctrl.close();
        return new Promise<void>(() => signal?.addEventListener("abort", () => ctrl.error(new DOMException("aborted", "AbortError"))));
      },
    } as UnderlyingDefaultSource<Uint8Array> & { i: number }),
    { status: 200, headers: { "content-type": "text/event-stream" } },
  );
const ok = (content: string, finish = "stop") => streamed([sse([delta(content), { choices: [{ delta: {}, finish_reason: finish }] }])]);
const client = (extra: Partial<ConstructorParameters<typeof GrokClient>[0]> = {}) =>
  new GrokClient({ apiKey: "sk-secret", model: "grok-test", baseUrl: "https://api.x.ai/v1/", retryDelayMs: 1, ...extra });

beforeEach(() => {
  for (const k of ENV_KEYS) {
    savedEnv[k] = process.env[k];
    delete process.env[k];
  }
});
afterEach(() => {
  globalThis.fetch = realFetch;
  for (const k of ENV_KEYS) {
    if (savedEnv[k] === undefined) delete process.env[k];
    else process.env[k] = savedEnv[k];
  }
});

describe("GrokClient", () => {
  it("sends system + user to chat/completions with bearer auth and returns the text", async () => {
    stub(ok("<html></html>"));
    const text = await client().complete("SYS", "USR");
    assert.equal(text, "<html></html>");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://api.x.ai/v1/chat/completions");
    const headers = calls[0].init.headers as Record<string, string>;
    assert.equal(headers.Authorization, "Bearer sk-secret");
    const body = JSON.parse(String(calls[0].init.body));
    assert.equal(body.model, "grok-test");
    assert.deepEqual(body.messages, [
      { role: "system", content: "SYS" },
      { role: "user", content: "USR" },
    ]);
    assert.ok(body.max_completion_tokens >= 16000);
    assert.equal(body.stream, true);
  });

  it("concatenates streamed deltas, also when a chunk boundary splits a line", async () => {
    const raw = sse([delta("<html>"), delta("<body>Hallo"), delta("</body></html>", "stop")]);
    stub(streamed([raw.slice(0, 17), raw.slice(17, 60), raw.slice(60)]));
    assert.equal(await client().complete("s", "u"), "<html><body>Hallo</body></html>");
  });

  it("does not retry once output has started (no second paid answer)", async () => {
    stub(streamed([sse([delta("<html>halb")], false)], { failAfter: true }), ok("nie"));
    await assert.rejects(client().complete("s", "u"), (e: unknown) => e instanceof GrokError && e.kind === "network");
    assert.equal(calls.length, 1);
  });

  it("a stream that ends without finish_reason or [DONE] is an error", async () => {
    stub(streamed([sse([delta("<html>")], false)]));
    await assert.rejects(client().complete("s", "u"), (e: unknown) => e instanceof GrokError && e.kind === "network");
    assert.equal(calls.length, 1);
  });

  it("idle timeout: silence before the first chunk and between chunks", async () => {
    stub(streamed([], { hang: true }));
    await assert.rejects(client({ timeoutMs: 30 }).complete("s", "u"), (e: unknown) => e instanceof GrokError && e.kind === "timeout");
    assert.equal(calls.length, 1);
    stub(streamed([sse([delta("angefangen")], false)], { hang: true }));
    await assert.rejects(client({ timeoutMs: 30 }).complete("s", "u"), (e: unknown) => e instanceof GrokError && e.kind === "timeout");
    assert.equal(calls.length, 1);
  });

  it("lets a call override the model", async () => {
    stub(ok("x"));
    await client().complete("s", "u", { model: "grok-other" });
    assert.equal(JSON.parse(String(calls[0].init.body)).model, "grok-other");
  });

  it("retries on 429 and then succeeds", async () => {
    stub(json(429, { error: "slow down" }), ok("fine"));
    assert.equal(await client().complete("s", "u"), "fine");
    assert.equal(calls.length, 2);
  });

  it("retries on network errors", async () => {
    stub(new TypeError("fetch failed"), ok("back"));
    assert.equal(await client().complete("s", "u"), "back");
  });

  it("maps 401 to a German key error without leaking the key and does not retry", async () => {
    stub(json(401, { error: "bad key sk-secret" }));
    await assert.rejects(client().complete("s", "u"), (e: unknown) => {
      assert.ok(e instanceof GrokError);
      assert.equal(e.kind, "auth");
      assert.match(describeAiError(e) ?? "", /Schlüssel/);
      assert.ok(!(describeAiError(e) ?? "").includes("sk-secret"));
      return true;
    });
    assert.equal(calls.length, 1);
  });

  it("gives up after the retries on persistent 429", async () => {
    stub(json(429, {}), json(429, {}), json(429, {}));
    await assert.rejects(client().complete("s", "u"), (e: unknown) => e instanceof GrokError && e.kind === "rate");
    assert.equal(calls.length, 3);
  });

  it("maps 404 to unknown model, naming the model of the call (role override)", async () => {
    stub(json(404, { error: "no such model" }));
    await assert.rejects(client().complete("s", "u"), (e: unknown) => e instanceof GrokError && e.kind === "model" && /grok-test/.test(e.message));
    stub(json(404, { error: "no such model" }));
    await assert.rejects(
      client().complete("s", "u", { model: "grok-role" }),
      (e: unknown) => e instanceof GrokError && /grok-role/.test(e.message) && !/grok-test/.test(e.message),
    );
  });

  it("throws when the reply was cut off", async () => {
    stub(ok("<html>", "length"));
    await assert.rejects(client().complete("s", "u"), (e: unknown) => e instanceof GrokError && e.kind === "length");
  });

  it("throws on an empty reply", async () => {
    stub(ok("  "));
    await assert.rejects(client().complete("s", "u"), (e: unknown) => e instanceof GrokError && e.kind === "empty");
  });
});

describe("describeAiError", () => {
  it("passes agent errors through and hides internal ones", () => {
    assert.equal(describeAiError(new GrokError("empty", "Grok hat keine Antwort geliefert.")), "Grok hat keine Antwort geliefert.");
    assert.equal(describeAiError(new Error("EACCES: /var/app/data/projects/x/project.json")), null);
  });
});

describe("createAiClient", () => {
  it("returns null without any key", () => assert.equal(createAiClient(), null));

  it("uses Grok when XAI_API_KEY is set, with default and override model", () => {
    process.env.XAI_API_KEY = "k";
    const c = createAiClient();
    assert.ok(c instanceof GrokClient);
    assert.match(c.label, /^Grok \(grok-/);
    process.env.XAI_MODEL = "grok-x";
    assert.equal(createAiClient()?.label, "Grok (grok-x)");
  });

  it("falls back to Claude with Anthropic credentials", () => {
    process.env.ANTHROPIC_API_KEY = "a";
    assert.equal(createAiClient()?.label, "Claude (claude-haiku-5-5)");
  });

  it("prefers Grok when both are set; AI_PROVIDER overrides", () => {
    process.env.XAI_API_KEY = "k";
    process.env.ANTHROPIC_API_KEY = "a";
    assert.equal(createAiClient()!.label, "Grok (grok-4.7), Ersatz: Claude (claude-haiku-5-5)");
    process.env.AI_PROVIDER = "grok";
    assert.equal(createAiClient()!.label, "Grok (grok-4.7)");
    process.env.AI_PROVIDER = "claude";
    assert.match(createAiClient()!.label, /^Claude/);
    process.env.AI_PROVIDER = "none";
    assert.equal(createAiClient(), null);
    process.env.AI_PROVIDER = "grok";
    delete process.env.XAI_API_KEY;
    assert.equal(createAiClient(), null);
  });
});

describe("FallbackClient", () => {
  const client = (label: string, run: () => string) => {
    const calls: ({ model?: string } | undefined)[] = [];
    return { calls, label, complete: async (_s: string, _u: string, opts?: { model?: string }) => (calls.push(opts), run()) };
  };
  const failing = (label: string, message: string) =>
    client(label, () => {
      throw new AgentError(message);
    });

  it("uses the primary while it works", async () => {
    const a = client("A", () => "from a");
    const b = client("B", () => "from b");
    assert.equal(await new FallbackClient(a, b).complete("s", "u", { model: "m" }), "from a");
    assert.equal(b.calls.length, 0);
  });

  it("runs the turn on the second endpoint when the first fails, without the role model", async () => {
    const a = failing("A", "Schlüssel ungültig.");
    const b = client("B", () => "from b");
    assert.equal(await new FallbackClient(a, b).complete("s", "u", { model: "grok-x" }), "from b");
    assert.deepEqual(b.calls, [undefined]);
  });

  it("names both causes when both fail", async () => {
    const both = new FallbackClient(failing("A", "Schlüssel ungültig."), failing("B", "Rate Limit."));
    await assert.rejects(both.complete("s", "u"), (err: unknown) => {
      assert.ok(err instanceof AgentError);
      assert.match(err.message, /A: Schlüssel ungültig\. B: Rate Limit\./);
      return true;
    });
  });
});
