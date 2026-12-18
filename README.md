# ensemble

Mehrere Personen arbeiten mit einem Team aus KI-Agenten (PM, Frontend, Backend, QA) an einem Kundenprojekt.
Die Agenten zerlegen den Auftrag in Tickets und bauen eine statische Website; alle sehen Board, Agentenschritte und die Seite live.

Ein Node-Prozess (`backend/`) liefert das Frontend, die API (`/api`), die gebauten Seiten (`/sites/<projektId>/`) und den Live-Zustand jedes Projekts als Event-Stream (SSE) aus.
Läuft auf **AWS Elastic Beanstalk**; Projektdaten liegen in einem Ordner (Entwicklung) oder in S3 (Deploy).

## Lokal starten

```bash
npm run install:all
cd backend && npm run dev     # Server auf :8787
cd frontend && npm run dev    # http://localhost:5173, Vite leitet /api und /sites an :8787 weiter
```

Ohne `XAI_API_KEY`/`ANTHROPIC_API_KEY` läuft der Demo-Lauf ohne echte KI. Projektdaten landen dann in `backend/data/`.

| Variable | Wo | Standard |
|---|---|---|
| `PORT` | backend | `8787` (auf EB setzt EB `8080`) |
| `STATIC_DIR` | backend | `public` (gebautes Frontend) |
| `DATA_DIR` | backend | `data` (nur ohne S3) |
| `AGENTS_DIR` | backend | `agents` (Rollen-Definitionen, relativ zum Arbeitsverzeichnis) |
| `S3_BUCKET` | backend | leer = Ordner statt S3 |
| `S3_PREFIX` | backend | leer (Ordner im Bucket) |
| `AWS_REGION` | backend | `eu-north-1` |
| `XAI_API_KEY`, `XAI_MODEL` | backend | Grok API (xAI) |
| `ANTHROPIC_API_KEY` | backend | Claude: springt ein, wenn Grok ausfällt; ohne `XAI_API_KEY` der einzige Anbieter |
| `AI_PROVIDER` | backend | Erzwingt einen Anbieter ohne Ersatz: `grok`, `claude` oder `none` |

Vorlagen: `backend/.env.example`, `frontend/.env.example`. Keys nur über Umgebungsvariablen, nie ins Repo.

## Regeln im Server

Die API ist in `shared/api.ts` beschrieben. Was der Server dabei durchsetzt:

- **Anmeldung:** Der Sitzungs-Token gilt nur im Header `Authorization: Bearer …`, nie in der URL. Den Event-Stream öffnet der Client mit einem
  Stream-Ticket (`POST /api/projects/:id/stream-ticket`, einmal gültig, 60 Sekunden, an Person und Projekt gebunden). Ein offener Stream endet,
  wenn die Sitzung abgemeldet wird oder abläuft oder die Person kein Mitglied mehr ist.
- **Erste gültige Antwort gewinnt (F07):** Änderungen an einem Projekt laufen nacheinander und entscheiden auf dem aktuellen Stand. Eine beantwortete
  Rückfrage wird sofort gespeichert, erst danach entsteht das Beschluss-Dokument; ein Neustart öffnet sie nicht wieder.
- **Bestätigen:** Eine Version ist freigegeben, wenn **jedes Mitglied** bestätigt hat, ob verbunden oder nicht. Wer während der Durchsicht beitritt,
  muss auch bestätigen. Verbindungsabbrüche ändern nichts. Bestätigungen und Anwesenheit hängen an der Nutzer-Id, nicht am Anzeigenamen.
- **Tickets in der Durchsicht:** Wird ein Ticket der geprüften Version (oder der nächsten Runde) geändert oder gelöscht, beginnen die Bestätigungen
  von vorn; eine schon freigegebene Version geht zurück in die Durchsicht (`review`) und braucht eine neue Freigabe.
- **Protokolle:** Freigaben (wer, was, wann) liegen in `project.json` in einer Liste, die nie gekürzt wird, und erscheinen als Ereignis der Art
  `approval`; jede Versionsfreigabe bekommt zusätzlich ein eigenes Dokument unter `freigaben/`. `POST /api/projects/:id/approvals` protokolliert
  die Freigabe einer Person (z. B. Umfang und Kosten eines Angebots). Dokumente unter `freigaben/` und `beschluesse/` sowie Beschlüsse lassen
  sich über die API weder ändern noch löschen noch neu anlegen (403).
- **Fehlertexte:** Mitglieder sehen nur die deutschen Meldungen der KI-Anbindung; andere Fehler eines Laufs erscheinen als allgemeiner Hinweis,
  die Einzelheiten stehen im Server-Log.

### Grenzen

Alle Werte stehen in `backend/src/config/limits.ts`. Überschreitungen beantwortet der Server mit 400, 409 oder 429 und einer deutschen Meldung.

| Was | Grenze |
|---|---|
| Neue Projekte pro Person | 10 pro Stunde, 50 eigene insgesamt (jedes startet einen Planungsaufruf der KI) |
| Offene Fragen zur Seite | 1 pro Projekt gleichzeitig (jede ist ein KI-Aufruf), 100 insgesamt |
| Anmerkungen | 200 pro Projekt |
| Text einer Frage, Anmerkung oder Freigabe | 1000 Zeichen |
| Tickets / Uploads / Dokumente im Second Brain | 200 / 40 / 200 pro Projekt |
| Freigaben | 500 pro Projekt (werden nie gekürzt) |
| Anfragegröße | 2 MB beim Anlegen eines Projekts, sonst 1 MB (nginx auf EB lässt 3 MB durch) |
| Gespeicherte Versionen unter `history/` | die letzten 10 |
| Falsche Passwörter | 8 pro Adresse und E-Mail, 100 pro E-Mail, 40 pro Adresse in 15 Minuten |

## Tests

```bash
cd backend && npm test                     # npx tsx --test tests/*.test.ts
cd frontend && node --test tests/brain.test.mjs
npm run typecheck                          # im Repo-Root: backend und frontend
```

## Deploy auf Elastic Beanstalk

Jeder Push auf `main` wird automatisch deployt: GitHub → CodePipeline → CodeBuild (`buildspec.yml`) → Elastic Beanstalk.
Einrichtung Schritt für Schritt, inklusive S3-Persistenz und HTTPS: [deploy/elasticbeanstalk/SETUP.md](deploy/elasticbeanstalk/SETUP.md).

Manuell geht es auch: `npm run bundle:eb` erzeugt `dist/ensemble-eb.zip` zum Hochladen.

**Wichtig:** Der Live-Zustand liegt im Arbeitsspeicher des Servers. Es muss genau **eine** Instanz laufen, kein Auto-Scaling.
Ohne `S3_BUCKET` gehen die Projektdaten bei jedem Deploy verloren.

## Struktur

```
backend/
  src/app.ts       Verteilung der Anfragen (API, gebaute Seiten, Frontend)
  src/config/      Umgebungsvariablen, Grenzen (limits.ts)
  src/storage/     Speicher: Ordner (FsStorage) oder S3 (S3Storage)
  src/auth/        Konten, Einladungen
  src/build/       Projektzustand, Agenten-Lauf
  src/http/        Auslieferung des Frontends, Fehler
  agents/          Rollen-Definitionen (Markdown)
  tests/
frontend/          React + Vite
shared/            Typen zwischen Client und Server
deploy/elasticbeanstalk/  Bundle-Skript, nginx-Konfiguration, SETUP.md
```
