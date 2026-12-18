export const WS_URL: string =
  import.meta.env.VITE_WS_URL ?? `${location.protocol === "https:" ? "wss" : "ws"}://${location.hostname}:8787`;

/** Room comes from ?room=…, so different teams can use separate rooms. */
export function currentRoomId(): string {
  return new URLSearchParams(location.search).get("room") ?? "lobby";
}
