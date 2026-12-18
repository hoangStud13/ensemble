import { randomUUID, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { parseEnv } from "node:util";
import { AccessToken, RoomAgentDispatch, RoomConfiguration, TrackSource } from "livekit-server-sdk";

const loopback = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);

const issued: number[] = [];

// Pick up manual edits without restarting a running development server.
async function settings() {
  if (process.env.NODE_ENV === "production") return process.env;
  try {
    const source = await readFile("../.env.local", "utf8");
    return { ...parseEnv(source), ...process.env };
  } catch {
    return process.env;
  }
}

// This pilot uses private, single-speaker rooms. No project data or model keys go in the token.
export async function handleVoiceSession(req: IncomingMessage, res: ServerResponse) {
  function reply(status: number, data: object) {
    res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(JSON.stringify(data));
  }

  if (req.method !== "POST") return reply(405, { error: "POST erforderlich." });
  const origin = URL.parse(req.headers.origin ?? "");
  if (!origin || origin.host !== req.headers.host || req.headers["x-ensemble-voice"] !== "1") {
    return reply(403, { error: "Ungültiger Ursprung der Sprachsitzung." });
  }

  const env = await settings();
  const local = loopback.has(req.socket.remoteAddress ?? "") && loopback.has(String(req.headers["x-ensemble-client"]))
    && ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)
    && process.env.NODE_ENV !== "production";
  if (!local) {
    const code = Buffer.from(env.VOICE_ACCESS_CODE ?? "");
    const input = Buffer.from(String(req.headers["x-voice-code"] ?? ""));
    if (origin.protocol !== "https:" || code.length < 24) {
      return reply(403, { error: "Für weitere Geräte sind HTTPS und ein VOICE_ACCESS_CODE erforderlich." });
    }
    if (code.length !== input.length || !timingSafeEqual(code, input)) {
      return reply(401, { error: "Bitte den Zugangscode für die Sprachsteuerung eingeben." });
    }
  }

  const { LIVEKIT_URL: url, LIVEKIT_API_KEY: key, LIVEKIT_API_SECRET: secret } = env;
  if (!url || URL.parse(url)?.protocol !== "wss:" || !key || !secret || (local && !env.MAZED_API_KEY)) {
    return reply(503, { error: "Mazed und LiveKit sind noch nicht eingerichtet. Trage die vier Werte in .env.local ein und starte den Sprachagenten." });
  }

  const now = Date.now();
  while (issued.length && issued[0] < now - 60_000) issued.shift();
  if (issued.length >= 20) return reply(429, { error: "Zu viele Sitzungen. Bitte kurz warten." });
  issued.push(now);
  try {
    const identity = "speaker-" + randomUUID();
    const room = "ensemble-" + randomUUID();
    const token = new AccessToken(key, secret, { identity, ttl: 120 });
    token.addGrant({
      room, roomJoin: true, canSubscribe: true, canPublishData: true,
      canPublish: true, canPublishSources: [TrackSource.MICROPHONE],
    });
    token.roomConfig = new RoomConfiguration({
      agents: [new RoomAgentDispatch({ agentName: "ensemble-pm", metadata: JSON.stringify({ identity }) })],
    });
    reply(200, { url, token: await token.toJwt() });
  } catch {
    reply(503, { error: "Die Sprachsitzung konnte nicht erstellt werden." });
  }
}
