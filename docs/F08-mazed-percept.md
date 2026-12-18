# F08 · Tickets per Sprache mit Mazed Percept-1

## Sprachsteuerung im Board

Auf dem Board **Mit PM sprechen** anklicken, beim ersten Mal das Mikrofon erlauben und auf **Der PM-Agent hört zu** warten. Die Sprachsteuerung verwendet Englisch. Eindeutige Befehle ändern das aktuelle Board direkt. Der Agent soll bei mehrdeutigen Angaben nachfragen. **Beenden** oder ein Wechsel aus dem Board beendet die Sitzung.

| Beispiel | Wirkung |
| --- | --- |
| “Create a high priority ticket called fix the mobile menu and assign it to the frontend agent.” | Erstellt ein Ticket und weist es dem eindeutigen Frontend-Agenten zu. |
| “Change the priority of that same ticket to low, and assign it to me.” | Ändert Priorität und Zuständigkeit am selben Ticket. |
| “Move this ticket to QA.” | Verschiebt das Ticket in die QA-Prüfung. |
| “Change the title to Mobile navigation.” | Ändert den Titel. Auch Beschreibung und Rolle lassen sich bearbeiten. |
| “Unassign this ticket.” | Hebt die Zuweisung auf. |
| “Rename the frontend agent to Alex.” | Ändert den Anzeigenamen des Agenten. |
| “Who is working on this ticket?” | Liest die Zuständigkeit vor. |

Bei **Aktuelles Ticket** kann man ein Ticket für „this ticket“ auswählen. Nach einer Änderung ist das bearbeitete Ticket ausgewählt. Die Ticketnummer lässt sich auch direkt nennen. Löschen, Freigaben, Merge und Kundenversand sind gesperrt. Die Sprachsteuerung ist auf das Board begrenzt. Die Vorschau unterstützt noch kein Point & Speak.

## Datenfluss

Der Node-Dienst stellt unter `POST /api/voice/session` ein auf zwei Minuten begrenztes Zugangstoken für einen eigenen Raum aus und fordert den Python-Worker `ensemble-pm` an. Das Token erlaubt nur das Mikrofon als Medienquelle. Die Sitzung kann nach dem Beitritt länger dauern. Der Browser nutzt den TURN-Relay von LiveKit, da die direkte WebRTC-Verbindung im lokalen Browser wiederholt abbrach.

Während des Gesprächs verarbeiten LiveKit und Mazed die Sprache und Teile des Board-Kontexts. Dazu gehören Projektname, Agentennamen und Ticketnummern. Bei Abfragen kommen kurze Ticketdaten und Namen der verfügbaren Personen hinzu. [LiveKit RPC](https://docs.livekit.io/transport/data/rpc/) verbindet den Worker mit dem Browser. Der Browser validiert die Aktionen, prüft die Ziele und übernimmt Änderungen mit der vorhandenen Board-Logik. Die API-Schlüssel bleiben auf dem Server bzw. beim Worker.

Der Projektstand liegt wie bisher im lokalen Browserspeicher. Andere Geräte bekommen diese Änderungen noch nicht automatisch. Für gemeinsamen Betrieb fehlen eine zentrale Speicherung mit Berechtigungsprüfung und die Verteilung der Änderungen an die verbundenen Clients.

### Einrichtung unter Windows

1. Im Projektstamm `.env.example` einmalig als `.env.local` kopieren, falls die lokale Datei noch fehlt. Die Werte für `LIVEKIT_URL` (wss://…), `LIVEKIT_API_KEY` und `LIVEKIT_API_SECRET` aus demselben [LiveKit-Projekt](https://cloud.livekit.io/) und `MAZED_API_KEY` von Mazed eintragen. Im lokalen Betrieb kann `VOICE_ACCESS_CODE` leer bleiben. Keine dieser Dateien mit echten Schlüsseln teilen.
2. Auf einer frischen Maschine mit Node ab 22.13, npm und Python 3.12 die Abhängigkeiten installieren. Bei vorhandener virtueller Umgebung genügt die letzte Zeile für Python-Updates.

```powershell
npm run install:all
py -3.12 -m venv voice-agent/.venv
& ./voice-agent/.venv/Scripts/python.exe -m pip install -r voice-agent/requirements.txt
```

3. Backend, Frontend und Worker in getrennten Terminals starten. Für den Worker genügt auf diesem Rechner die letzte Zeile, solange die Entwicklungsserver laufen.

```powershell
npm run dev:backend
npm run dev:frontend
& ./voice-agent/.venv/Scripts/python.exe voice-agent/agent.py dev --no-reload --log-level info
```

4. Lokal [das Board](http://127.0.0.1:5173/#/p/bistro-wien/board) öffnen, **Mit PM sprechen** wählen und den Mikrofonzugriff erlauben. Sobald der Agent bereit ist, einen englischen Befehl sprechen. Nach Änderungen an den Schlüsseln den Python-Worker neu starten. Der lokale Node-Dienst liest die Datei pro Anfrage.

### HTTPS für die Entwicklung

Das Skript `& ./voice-agent/.venv/Scripts/python.exe voice-agent/https_cert.py` erzeugt eine **neue** lokale Zertifikatskette für 30 Tage. Der Signierschlüssel wird verworfen. Nur zur Ersteinrichtung oder Erneuerung ausführen. Die öffentliche Datei `.certs/ensemble-root.crt` nach Prüfung des SHA-256-Fingerabdrucks im Benutzerkonto des Testgeräts als vertrauenswürdig importieren. Den privaten Schlüssel `.certs/localhost.key` weder verschicken noch einchecken. Nach Ende des Tests den zugehörigen Vertrauenseintrag wieder entfernen.

`npm run dev:https --prefix frontend` startet [HTTPS auf Port 5174](https://127.0.0.1:5174/#/p/bistro-wien/board). Bei Zertifikatswarnungen auf dem eigenen PC die Loopback-Adresse auf Port 5173 verwenden. HTTP und HTTPS haben getrennte lokale Projektdaten. Für einen LAN-Test den HTTPS-Server explizit mit `--host` auf der privaten IP starten und einen separaten zufälligen `VOICE_ACCESS_CODE` mit mindestens 24 Zeichen setzen. Der Code schützt den Testzugang und ersetzt keine Projektanmeldung. Im produktiven Betrieb ist eine serverseitige Nutzer- und Berechtigungsprüfung erforderlich.

### Tests ohne externe Dienste

```powershell
& ./voice-agent/.venv/Scripts/python.exe voice-agent/test_agent.py
& ./backend/node_modules/.bin/tsx.cmd --test backend/tests/voice.test.ts
Set-Location frontend
node --test --test-concurrency=1 tests/voice.test.mjs tests/brain.test.mjs
```


### Optionaler Live-Test

Der Test verwendet echte LiveKit- und Mazed-Dienste und kann Kosten verursachen. Die Server auf Port 5173 und 8787 sowie der Worker müssen laufen. Die ersten beiden englischen Sätze aus der Tabelle jeweils als separate synthetische WAV-Datei bereitstellen (PCM, 16 Bit, mono, gleiche Abtastrate). Die zweite Datei ist optional. Im Projektstamm ausführen.

```powershell
& ./voice-agent/.venv/Scripts/python.exe voice-agent/live_test.py create.wav followup.wav
```

Der Test sendet die Dateien an einen eigenen Raum und prüft das Ticket im Arbeitsspeicher mit der echten Board-Logik. Erwartet wird genau ein Ticket mit hoher Priorität für Alex, danach dasselbe Ticket mit niedriger Priorität für Tester. Das lokale Benutzerprojekt und das physische Mikrofon bleiben unberührt.
