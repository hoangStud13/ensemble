# Kundenprofil · Bistro Wien

Beispieldaten für F10. Die Plattformen kennzeichnen simulierte Nachrichten.
Beträge sind Nettopreise in Euro. Die Positionen des Hauptangebots entsprechen Angebot v1.

```json
{
  "industry": "Gastronomie · Wien, Österreich",
  "address": "Neubaugasse 18, 1070 Wien",
  "website": "bistro-wien.at",
  "phone": "+43 1 555 01 00",
  "contacts": [
    {
      "id": "anna",
      "name": "Anna Huber",
      "role": "Geschäftsführung",
      "phone": "+43 1 555 01 20",
      "task": "Freigaben & Budget"
    },
    {
      "id": "felix",
      "name": "Felix Bauer",
      "role": "Betriebsleitung",
      "phone": "+43 1 555 01 21",
      "task": "Reservierungen & Abläufe"
    }
  ],
  "manager": {
    "id": "lena",
    "name": "Lena Berger",
    "role": "Projektleitung",
    "phone": "+43 1 555 01 31",
    "task": "Projektkoordination"
  },
  "decisions": [
    {
      "id": "menu",
      "title": "Menü-Vorbestellung ergänzen?",
      "date": "2026-12-18",
      "closed": false,
      "summary": "Anna Huber möchte die Vorbestellung für Weihnachtsfeiern anbieten. Die Freigabe für zwei zusätzliche Personentage steht noch aus.",
      "impact": "Menüauswahl und Küchenübersicht sind im Angebot v1 nicht enthalten. Die Erweiterung erfordert 2 zusätzliche Personentage.",
      "messages": [
        {
          "from": "Anna Huber",
          "platform": "Slack",
          "source": "#bistro-wien",
          "when": "18. Dez. · 13:08",
          "text": "Können Gäste bei der Reservierung auch gleich ein Menü vorbestellen? Wäre super für Weihnachtsfeiern."
        },
        {
          "from": "Felix Bauer",
          "platform": "Teams",
          "source": "Projektgruppe Bistro Wien",
          "when": "18. Dez. · 13:26",
          "text": "Für die Küche reicht eine Übersicht pro Abend mit der Anzahl je Menü."
        },
        {
          "from": "Anna Huber",
          "platform": "Outlook",
          "source": "Betreff · Zusatzkosten für die Vorbestellung",
          "when": "18. Dez. · 14:02",
          "text": "Könnt ihr uns vorab sagen, was das zusätzlich kostet und ob der Starttermin bleibt?"
        }
      ],
      "draft": "Hallo Anna, die Menü-Vorbestellung mit der Übersicht für die Küche würde zusätzlich 1.800 € netto kosten. Wir planen dafür zwei Personentage nach dem Start ein. Der Starttermin bleibt damit unverändert. Passt das für euch?",
      "extra": "menu-extra"
    },
    {
      "id": "group",
      "title": "Gruppen von 7 bis 12 Gästen manuell bestätigen",
      "date": "2026-12-17",
      "closed": true,
      "summary": "Bis zu 6 Gäste buchen direkt. Bei 7 bis 12 Gästen prüft das Bistro die Anfrage. Ab 13 Gästen erscheint die Telefonnummer.",
      "impact": "Das Reservierungs-Widget und die Admin-Ansicht decken diese Buchungsregel ab. Es entstehen keine Mehrkosten.",
      "messages": [
        {
          "from": "Felix Bauer",
          "platform": "Teams",
          "source": "Betriebsabläufe",
          "when": "16. Dez. · 09:20",
          "text": "Bei großen Gruppen müssen wir erst klären, wie wir die Tische zusammenstellen."
        },
        {
          "from": "Lena Berger",
          "platform": "Outlook",
          "source": "Betreff · Buchungsregeln",
          "when": "16. Dez. · 11:15",
          "text": "Wir schlagen vor, dass bis zu 6 Gäste direkt buchen. Für 7 bis 12 Gäste senden wir euch eine Anfrage. Ab 13 Gästen zeigen wir die Telefonnummer."
        },
        {
          "from": "Anna Huber",
          "platform": "Slack",
          "source": "#bistro-wien",
          "when": "17. Dez. · 16:20",
          "text": "Passt für uns. Wir bestätigen Gruppen von 7 bis 12 Gästen einzeln. Größere Gruppen rufen uns an."
        }
      ]
    },
    {
      "id": "payment",
      "title": "Reservierung ohne Anzahlung starten",
      "date": "2026-12-14",
      "closed": true,
      "summary": "Gäste können einen Tisch ohne Onlinezahlung buchen. Eine Anbindung an das Kassensystem ist im ersten Angebot ausgeschlossen.",
      "impact": "Zahlungen sind im Angebot ausgeschlossen. Der Start ohne Anzahlung entspricht dem vereinbarten Umfang. Es entstehen keine Mehrkosten.",
      "messages": [
        {
          "from": "Anna Huber",
          "platform": "Outlook",
          "source": "Betreff · Umfang der ersten Version",
          "when": "13. Dez. · 10:12",
          "text": "Wir möchten zunächst nur Tische reservieren lassen. Die Gäste zahlen vor Ort."
        },
        {
          "from": "Lena Berger",
          "platform": "Slack",
          "source": "#bistro-wien",
          "when": "13. Dez. · 11:45",
          "text": "Dann lassen wir Onlinezahlungen und die Kassenanbindung aus dem ersten Angebot heraus."
        },
        {
          "from": "Anna Huber",
          "platform": "Teams",
          "source": "Projektgruppe Bistro Wien",
          "when": "14. Dez. · 09:35",
          "text": "Einverstanden. Wir starten ohne Anzahlung und ohne Anbindung an die Kasse."
        }
      ],
      "draft": "Dann lassen wir Onlinezahlungen und die Kassenanbindung aus dem ersten Angebot heraus."
    }
  ],
  "offers": [
    {
      "id": "menu-extra",
      "date": "2026-12-18",
      "title": "Menü-Vorbestellung",
      "name": "Zusatzangebot",
      "description": "Erweiterung der Reservierung um eine Menüauswahl und eine Tagesübersicht für die Küche. Die Umsetzung ist nach dem Start vorgesehen.",
      "accepted": false,
      "lines": [
        {
          "label": "Menüauswahl bei der Buchung",
          "days": 1,
          "amount": 900
        },
        {
          "label": "Tagesübersicht für die Küche",
          "days": 1,
          "amount": 900
        }
      ]
    },
    {
      "id": "base",
      "date": "2026-12-14",
      "title": "Online-Reservierung",
      "name": "Angebot v1",
      "description": "Reservierungsfunktion für die Website von Bistro Wien. Zahlungen und eine Anbindung an das Kassensystem sind nicht enthalten.",
      "accepted": true,
      "lines": [
        {
          "label": "Reservierungs-Widget",
          "days": 3,
          "amount": 2700
        },
        {
          "label": "Admin-Ansicht für Anfragen",
          "days": 2,
          "amount": 1800
        },
        {
          "label": "Tests und Abnahme",
          "days": 1,
          "amount": 900
        }
      ]
    }
  ]
}
```
