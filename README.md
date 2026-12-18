# ensemble

Echtzeit-Kollaboration (Ziel: Miro-artiges Board). Aktueller Stand: Live-Cursor, max. 5 Personen pro Raum.

Läuft komplett auf **AWS Elastic Beanstalk**: Ein Node-Prozess liefert die Seite aus und stellt den WebSocket (`/ws`) bereit.

## Lokal starten

```bash
npm run install:all
npm run dev:backend    # Server auf :8787
npm run dev:frontend   # http://localhost:5173 (leitet /ws an den Server weiter)
```

Mehrere Tabs öffnen, um die Cursor zu sehen. Eigener Raum: `http://localhost:5173/?room=team-a`.
Andere im selben Netzwerk erreichen die Seite über die Network-URL, die Vite ausgibt.

| Variable | Wo | Standard |
|---|---|---|
| `PORT` | backend | `8787` (auf EB setzt EB `8080`) |
| `MAX_USERS_PER_ROOM` | backend | `5` |
| `STATIC_DIR` | backend | `public` (gebautes Frontend) |
| `VITE_WS_URL` | frontend | `/ws` auf dem eigenen Host |

## Deploy auf Elastic Beanstalk

```bash
npm run bundle:eb      # erzeugt dist/ensemble-eb.zip
```

Erstes Mal in der AWS-Konsole → Elastic Beanstalk → **Create environment**:

1. Web server environment, Platform **Node.js 22** (Amazon Linux 2023)
2. Application code: **Upload your code** → `dist/ensemble-eb.zip`
3. Presets: **Single instance** (genau eine Instanz, siehe unten)

Jede weitere Version: Environment → **Upload and deploy** → neue Zip-Datei.
Mit der EB CLI geht es auch: `deploy: artifact: dist/ensemble-eb.zip` in `.elasticbeanstalk/config.yml`, dann `eb deploy`.

**Wichtig:** Räume liegen im Arbeitsspeicher des Servers. Es muss genau **eine** Instanz laufen,
sonst landen Leute desselben Raums auf verschiedenen Servern. Kein Auto-Scaling aktivieren.

HTTPS: Die EB-Adresse (`*.elasticbeanstalk.com`) läuft über HTTP. Für HTTPS eine CloudFront-Distribution
mit der EB-Umgebung als Origin davorsetzen (CloudFront unterstützt WebSockets).

## Struktur

```
backend/
  src/config/      Umgebungsvariablen
  src/http/        Auslieferung des gebauten Frontends
  src/realtime/    WebSocket-Server (/ws), Heartbeat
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
deploy/
  elasticbeanstalk/  Bundle-Skript und nginx-Konfiguration für WebSockets
```
