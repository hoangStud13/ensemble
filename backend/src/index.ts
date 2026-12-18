import { startRealtimeServer } from "./realtime/server";

const wss = startRealtimeServer();

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    wss.close();
    process.exit(0);
  });
}
