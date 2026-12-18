# Ensemble – Projektbeschreibung

> Grok Build Hackathon Wien · 18.12.2026 · 3 Personen · 6 Stunden · 18 Checkboxen
>
> **Leitprinzip: Der Agent bereitet vor, der Mensch gibt frei.**

## 1. Kontext

### Ausgangslage
KI-Agenten schreiben Code, E-Mails und Angebote im Terminal einer einzelnen Person. Das Team sieht die Arbeit oft erst nach dem Git-Push. Kundennachrichten und Aufgaben liegen in anderen Tools.

### Aufgabenstellung
Mindestens zwei Menschen arbeiten mit ihren KI-Agenten gleichzeitig am selben Kundenprojekt, jeder am eigenen Laptop. Alle sehen live, wer woran arbeitet, vergeben Aufgaben und beantworten Rückfragen ohne Terminalbefehle. Kundennachrichten, Angebote und Aufgaben bleiben im selben Projekt.

### Abnahmekriterium (Definition of Done für die Demo)
**Kann eine zweite Person die Rückfrage beantworten und die geprüfte Änderung am eigenen Laptop freigeben?**

---

## 2. Probleme und Lösungen

| ID | Bereich | Problem | Lösung |
|---|---|---|---|
| **A** | Projektwissen | Projektwissen verteilt sich auf E-Mails, Meetings und Dateien. | Ein Second Brain bündelt Quellen und bestätigte Regeln für alle Agenten. |
| **B** | Zusammenarbeit | Vor dem Git-Push bleibt die Arbeit der anderen unsichtbar. | Ein gemeinsamer Workspace zeigt Aufgaben, Fortschritt und Blockaden in Echtzeit. |
| **C** | Bedienung | Terminalbefehle erschweren den Einstieg ins Projekt. | Das Team steuert Agenten per Klick, Drag-and-drop oder Sprache direkt in der Vorschau. |
| **D** | Verantwortung | Wer darf eine Änderung oder ein Angebot freigeben? | Eine zuständige Person prüft den Entwurf. Ensemble protokolliert die Freigabe. |

---

## 3. Funktionsbereiche

| ID | Funktion | Löst | Priorität (Demo) |
|---|---|---|---|
| F01 | Second Brain | A | Must |
| F02 | Agententeam | B | Must |
| F03 | Gemeinsamer Workspace | B | Must |
| F04 | Aufgaben und Zuständigkeiten | B, C | Must (Auto-Planung: Hoch) |
| F05 | Live-Aktivität der Agenten | B | Must |
| F06 | Übergaben zwischen Agenten | B | Hoch |
| F07 | Rückfragen und Freigaben | D | Must |
| F08 | Sprachsteuerung und Point & Speak | C | Hoch |
| F09 | Live-Vorschau, Tests und Abnahme | C, D | Must |
| F10 | Kundenkommunikation und Angebote | A, D | Must (Impact-Check: Hoch) |

### F01 · Second Brain (A)
Alle Agenten nutzen dieselben Markdown-Dateien, Projektregeln und Beschlüsse. Das Team ergänzt E-Mails und Meetingnotizen per Upload oder MCP.
- [x] Projektwissen liegt als Markdown im Projekt, mit Beispieldaten
- [x] Alle Agenten lesen dieselbe Quelle
- [x] Bestätigte Entscheidungen (aus F07) werden hier gespeichert

### F02 · Agententeam (B)
Der PM-Agent plant die Arbeit. Frontend und Backend setzen sie um. Der QA-Agent prüft das Ergebnis anhand der vereinbarten Kriterien.
- [ ] Vier Rollen: PM, Frontend, Backend, QA
- [ ] Code wird tatsächlich durch Grok geändert

### F03 · Gemeinsamer Workspace (B)
Mehrere Personen arbeiten gleichzeitig im selben Projekt. Zuweisungen, Kommentare und Antworten erscheinen sofort auf allen Laptops.
- [ ] Echtzeitabgleich auf mindestens zwei Laptops

### F04 · Aufgaben und Zuständigkeiten (B, C)
Der PM-Agent schlägt Teilaufgaben und Abhängigkeiten vor. Das Team priorisiert sie und weist sie per Klick oder Drag-and-drop Menschen oder Agenten zu.
- [ ] Zuweisung an Mensch oder Agent per Klick oder Drag-and-drop
- [ ] Priorisierung durch das Team

### F05 · Live-Aktivität der Agenten (B)
Jede Agentenkarte zeigt die aktuelle Aufgabe, den laufenden Arbeitsschritt, betroffene Dateien und offene Fragen. Das Team erkennt Blockaden frühzeitig.
- [ ] Agentenkarte: Aufgabe, aktueller Schritt, betroffene Dateien, offene Fragen
- [ ] Blockaden sind sichtbar

### F06 · Übergaben zwischen Agenten (B)
Nach der Umsetzung übergibt der Entwickler-Agent die Änderung an QA. Schlägt ein Test fehl, gibt QA den Fehler mit dem Testbericht zurück.
- [ ] Übergabe Dev → QA
- [ ] Rückgabe QA → Dev mit Testbericht bei Fehlschlag

### F07 · Rückfragen und Freigaben (D)
Das Team beantwortet Rückfragen per Auswahlkarte. Die erste gültige Antwort gilt für alle. Der Agent arbeitet weiter und speichert die Entscheidung im Projekt.
- [ ] Rückfrage erscheint als Auswahlkarte auf allen Laptops
- [ ] Erste gültige Antwort gewinnt und gilt für alle
- [ ] Agent setzt die Arbeit fort, Entscheidung wird im Projekt gespeichert (→ F01)
- [ ] Freigabe wird protokolliert

### F08 · Sprachsteuerung und Point & Speak (C)
Ein Teammitglied markiert ein Element in der Vorschau und beschreibt den Wunsch per Sprache. Alternativ wählt es die Änderung per Klick aus.
- [ ] Element in der Vorschau markieren
- [ ] Wunsch per Sprache (Mazed) oder per Klick auswählen

### F09 · Live-Vorschau, Tests und Abnahme (C, D)
Das Team probiert die geänderte Anwendung aus, vergleicht den Code und prüft die Testergebnisse. Es gibt die Version frei oder fordert eine Korrektur an.
- [ ] Interaktive Vorschau der geänderten Anwendung
- [ ] Code-Vergleich (Diff)
- [ ] QA-Testergebnisse sichtbar
- [ ] Aktionen: Freigeben / Korrektur anfordern

### F10 · Kundenkommunikation und Angebote (A, D)
Der PM-Agent vergleicht neue Wünsche mit dem Angebot und entwirft eine Antwort. Vor dem Versand prüft ein Mensch Umfang und Kosten.
- [x] Kundennachricht und Angebot liegen im Projekt
- [x] PM-Agent entwirft Antwort
- [x] Mensch prüft Umfang und Kosten vor dem Versand

---

## 4. Demo-Scope (18 Checkboxen)

### Must-have (9)
- [x] Projektwissen mit Markdown und Beispieldaten *(F01)*
- [ ] Vier Rollen für PM, Frontend, Backend und QA *(F02)*
- [ ] Echtzeitabgleich auf mindestens zwei Laptops *(F03)*
- [ ] Zuweisung per Klick oder Drag-and-drop *(F04)*
- [ ] Live-Status und aktuelle Aktion je Agent *(F05)*
- [ ] Rückfragen und menschliche Freigabe *(F07)*
- [x] Kundennachricht und Angebot im Projekt *(F10)*
- [ ] Echte Codeänderung durch Grok *(F02)*
- [ ] Interaktive Vorschau und QA-Tests *(F09)*

### Hohe Priorität (4)
- [ ] Point & Speak mit Mazed *(F08)*
- [ ] Automatische Aufgabenplanung *(F04)*
- [ ] Übergaben zwischen Agenten *(F06)*
- [ ] Auswirkungen neuer Wünsche prüfen *(F10)*

### Optional (1)
- [ ] Live-Cursor und Pixel-Avatare *(F03)*

### Später – nicht für die Demo (4)
- Vollständige MCP-Integrationen
- Vektordatenbank und komplexes RAG
- Eigene Agenten konfigurieren
- Vollständiges Angebotsmanagement

---

## 5. Demo-Szenario: Bistro Wien

Zwei Laptops zeigen dieselbe Buchungsregel:

| Gäste | Verhalten |
|---|---|
| 1–6 | Direkt buchen |
| 7–12 | Anfrage senden |
| ab 13 | Telefonnummer anzeigen |

**Ablauf (Abnahme):**
1. Person 1 gibt einen Wunsch zur Buchungsregel ein.
2. Agent setzt die Änderung um und stellt eine Rückfrage.
3. Person 2 beantwortet die Rückfrage am eigenen Laptop.
4. QA prüft, die Vorschau zeigt auf beiden Laptops dieselbe Regel.
5. Person 2 gibt die geprüfte Änderung frei. Ensemble protokolliert die Freigabe.

---

## 6. Offene Punkte
- Tech-Stack und Echtzeit-Sync (noch nicht festgelegt)
- Aufteilung der 3 Personen auf die Must-haves
