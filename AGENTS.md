# AGENTS.md – Ensemble (Grok Build Hackathon Wien)

Anweisungen für Coding-Agenten (Codex, Claude Code, Grok) in diesem Repo.
Die fachliche Quelle ist **`project.md`**. Lies sie vor jeder Aufgabe.

## Leitprinzip
**Der Agent bereitet vor, der Mensch gibt frei.**
- Du schlägst vor, implementierst und testest. Merge, Versand an Kunden und Freigaben macht immer ein Mensch.
- Wenn eine Entscheidung fachlich offen ist, stellst du eine Rückfrage, statt zu raten.

## Ziel und Abnahme
Mindestens zwei Personen arbeiten mit ihren Agenten gleichzeitig am selben Projekt, jeder am eigenen Laptop.
Die Demo gilt als bestanden, wenn gilt:
> Eine zweite Person kann die Rückfrage beantworten und die geprüfte Änderung am eigenen Laptop freigeben.

Jede Änderung soll diesem Satz näher kommen. Was nicht dazu beiträgt, gehört nicht in die 6 Stunden.

## Scope-Regeln
1. Baue zuerst die **Must-haves** aus `project.md` Abschnitt 4, dann **Hohe Priorität**, dann **Optional**.
2. Alles unter **Später** wird nicht gebaut: keine vollständigen MCP-Integrationen, keine Vektordatenbank oder komplexes RAG, keine konfigurierbaren eigenen Agenten, kein vollständiges Angebotsmanagement.
3. Beziehe dich in Commits, Branches und PRs auf die Funktions-ID (`F01`–`F10`), z. B. `F07: Auswahlkarte für Rückfragen`.
4. Wenn du einen Demo-Punkt erledigt hast, hake ihn in `project.md` ab (`- [x]`). Ändere sonst nichts an `project.md`, außer du wirst darum gebeten.

## Fachliche Regeln, die nicht brechen dürfen
- **Erste gültige Antwort gewinnt** (F07): Eine Rückfrage wird genau einmal beantwortet. Die Antwort gilt für alle Clients und wird im Projektwissen gespeichert.
- **Freigaben werden protokolliert** (D): wer, was, wann.
- **Echtzeit** (F03): Zuweisungen, Kommentare, Antworten und Agentenstatus erscheinen sofort auf allen verbundenen Laptops.
- **Kein Versand ohne Mensch** (F10): Antworten an Kunden und Angebote bleiben Entwürfe, bis ein Mensch Umfang und Kosten geprüft hat.
- **Agentenstatus ist sichtbar** (F05): aktuelle Aufgabe, laufender Schritt, betroffene Dateien, offene Fragen.

## Rollen im Produkt
Ensemble kennt vier Agentenrollen: **PM** (plant, zerlegt Aufgaben, entwirft Kundenantworten), **Frontend**, **Backend**, **QA** (prüft gegen vereinbarte Kriterien, gibt Fehler mit Testbericht zurück).
Halte diese Begriffe im Code und in der UI einheitlich.

## Demo-Daten: Bistro Wien
Die Buchungsregel ist der Referenzfall für Tests und Vorschau:

| Gäste | Verhalten |
|---|---|
| 1–6 | Direkt buchen |
| 7–12 | Anfrage senden |
| ab 13 | Telefonnummer anzeigen |

Die Grenzwerte 6/7 und 12/13 brauchen eigene Tests.

## Arbeitsweise
- Kleine, getrennte Änderungen. Eine Funktion pro Branch oder PR.
- Vor jedem Commit: Tests laufen lassen (siehe Befehle unten). Rote Tests nicht committen.
- Projektwissen (Regeln, Beschlüsse, Beispieldaten) liegt als Markdown im Repo, nicht hartcodiert im Code.
- UI-Texte auf Deutsch, Code und Bezeichner auf Englisch.
- Keine Secrets ins Repo. API-Keys nur über Umgebungsvariablen.
- Arbeiten mehrere Agenten parallel: nur die Dateien deiner Aufgabe anfassen. Bei Konflikten anhalten und nachfragen.

## Befehle

```bash
# install (beide Pakete):  npm run install:all
# dev:       cd backend && npm run dev      # Server auf :8787
#            cd frontend && npm run dev     # http://localhost:5173, Proxy für /api, /sites
# test:      cd backend && npm test         # = npx tsx --test tests/*.test.ts
#            cd frontend && node --test tests/brain.test.mjs
# typecheck: npm run typecheck              # backend und frontend
# build:     cd frontend && npm run build
# bundle:    npm run bundle:eb              # Elastic-Beanstalk-Bundle in dist/
```

## Offene Punkte
- Stack ist festgelegt: React + Vite im Frontend, Node-Server (plain `node:http`) mit SSE, Speicher auf Platte oder in S3, Grok API (xAI) für die Agenten.
- Der Live-Zustand liegt im Arbeitsspeicher einer einzelnen Instanz; Skalierung auf mehrere Instanzen ist offen.
