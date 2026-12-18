import { test } from "node:test";
import assert from "node:assert/strict";
import type { IncomingMessage, ServerResponse } from "node:http";
import { handleVoiceSession } from "../src/http/voice";

async function issue(headers: Record<string, string> = {}) {
  let status = 0;
  let body = "";
  await handleVoiceSession({
    method: "POST", socket: {remoteAddress:"127.0.0.1"},
    headers: { host: "localhost:5174", origin: "https://localhost:5174",
      "x-ensemble-client":"127.0.0.1", "x-ensemble-voice":"1", ...headers },
  } as IncomingMessage, {
    writeHead(code: number) { status = code; },
    end(data: string) { body = data; },
  } as ServerResponse);
  return {status, body: JSON.parse(body)};
}

test("development token is short-lived, microphone-only and dispatches a named agent", async () => {
  Object.assign(process.env, {
    NODE_ENV: "test", LIVEKIT_URL: "wss://test.invalid", LIVEKIT_API_KEY: "test",
    LIVEKIT_API_SECRET: "a".repeat(36), MAZED_API_KEY: "test-only", VOICE_ACCESS_CODE: "",
  });
  const result = await issue();
  assert.equal(result.status, 200);
  const claims = JSON.parse(Buffer.from(result.body.token.split(".")[1], "base64url").toString());
  assert.deepEqual(claims.video.canPublishSources, ["microphone"]);
  assert.ok(claims.exp - Math.floor(Date.now()/1000) <= 120);
  assert.equal(claims.roomConfig.agents[0].agentName, "ensemble-pm");
  assert.equal(JSON.parse(claims.roomConfig.agents[0].metadata).identity, claims.sub);
  assert.equal((await issue({origin:"https://other.invalid"})).status,403);
  assert.equal((await issue({"x-ensemble-client":"10.0.0.2"})).status,403);
  process.env.MAZED_API_KEY = "";
  assert.equal((await issue()).status,503);
});
