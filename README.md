# MAKROS

KI-Kalorien-Tracker als PWA: Essen fotografieren, die KI (Groq Vision) schätzt Kalorien und Makros, alles landet im Tageslog.

- **Stack:** Eine `index.html` — Vanilla JS, kein Build-Step
- **Features:** Foto-Analyse, Schnellauswahl (Favoriten), manuelle Eingabe, 7-Tage-Verlauf, Gewichts-Log, installierbar als App (PWA)
- **Daten:** bleiben komplett lokal im Browser (localStorage), kein Backend
- **API-Key:** eigener Groq-Key, wird beim ersten Start eingegeben ([console.groq.com/keys](https://console.groq.com/keys))

## Lokal starten

Einfach `index.html` über einen beliebigen Static-Server öffnen, z.B.:

```
npx http-server . -p 5510
```

## Deployment

Gehostet auf Vercel — jeder Push auf `main` deployt automatisch.
