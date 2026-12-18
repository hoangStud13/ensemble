# ensemble

## Web-App

1. Den Inhalt von public in den öffentlichen Ordner der App kopieren. Bei vorhandenem Manifest die icons-Einträge übernehmen und die bestehenden App-Einstellungen beibehalten.
2. Die Links aus head.html in den HTML-Kopf einfügen. Die Pfade setzen voraus, dass die App unter / liegt. Bei einem Unterpfad die Links entsprechend anpassen.
3. Das SVG-Favicon passt sich dem Systemdesign an. Das ICO enthält 16, 32 und 48 px.

## Logo

Alle Dateien in public/brand haben einen transparenten Hintergrund. Schwarz für helle Flächen, Weiß für dunkle. Die Schrift ist als Pfade enthalten. PNG-Größen geben die Breite an.

- logo für Navigation und Login
- symbol für eingeklappte Seitenleiste und kleine Flächen
- wordmark für reinen Schriftzug
- stacked für Hochformat und Startbildschirm

Beispiel für automatischen Wechsel nach Systemdesign

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="/brand/logo-white.svg">
  <img src="/brand/logo-black.svg" width="154" height="30" alt="ensemble">
</picture>
```

Bei manuell gewähltem App-Design die Datei anhand des aktiven Themes wählen.

## Plattformen

- iOS enthält ein deckendes 1024-px-Icon für den Einzelgrößenmodus im Xcode AppIcon-Set. Das Apple Touch Icon für die Web-App liegt in public.
- Android enthält eine Play-Store-Grafik und transparente Vordergrund- und Monochrom-Ebenen mit 432 px. Für adaptive Icons den Vordergrund unverändert auf Schwarz (#000000) legen. Die Rundung übernimmt das System.
- public/icons enthält normale und maskierbare PWA-Icons mit 192 und 512 px.
- extras enthält quadratische Avatare und Vorschaubilder für geteilte Links mit 1200 × 630 px. Für og:image das gewählte Bild öffentlich bereitstellen und seine vollständige URL eintragen.
