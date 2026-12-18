/**
 * The WebSocket lives on the same host as the page, at /ws.
 * In production the backend serves both; in development Vite proxies /ws to the backend.
 */
export const WS_URL: string =
  import.meta.env.VITE_WS_URL ?? `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`;

/** Room comes from ?room=…, so different teams can use separate rooms. */
export function currentRoomId(): string {
  return new URLSearchParams(location.search).get("room") ?? "lobby";
}
