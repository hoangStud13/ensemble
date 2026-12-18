# ensemble

Echtzeit-Kollaboration (Ziel: Miro-artiges Board). Aktueller Stand: Live-Cursor, max. 5 Personen pro Raum.

## Start

```bash
npm run install:all
npm run dev:backend    # WebSocket-Server auf ws://localhost:8787
npm run dev:frontend   # http://localhost:5173
```

Mehrere Tabs öffnen, um die Cursor zu sehen. Eigener Raum: `http://localhost:5173/?room=team-a`.
Andere im selben Netzwerk erreichen die Seite über die Network-URL, die Vite ausgibt.

| Variable | Wo | Standard |
|---|---|---|
| `PORT` | backend | `8787` |
| `MAX_USERS_PER_ROOM` | backend | `5` |
| `VITE_WS_URL` | frontend | `ws://<hostname>:8787` |

## Struktur

```
backend/
  src/config/      Umgebungsvariablen
  src/realtime/    WebSocket-Server, Heartbeat
  src/rooms/       Räume, Plätze (Limit), Broadcast
  tests/
frontend/
  src/app/         App-Shell
  src/pages/       Seiten
  src/features/    cursors/ (Live-Cursor), board/ (später: Canvas, Objekte)
  src/components/  geteilte UI-Bausteine
  src/hooks/       geteilte Hooks
  src/lib/         Konfiguration, Hilfsfunktionen
  src/styles/
shared/
  protocol.ts      Nachrichtentypen zwischen Client und Server (nur Typen)
```
