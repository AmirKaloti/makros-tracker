# MAKROS

KI-Kalorien-Tracker als PWA: Essen fotografieren, beschreiben oder den Barcode scannen. Die KI (Groq Vision) schätzt Menge, Kalorien und Makros, und alles landet im Tageslog.

**Live:** https://makros-tracker.vercel.app

## Features
- Erfassen per Foto, Text oder Barcode (OpenFoodFacts) mit Gramm-Regler
- Schnellauswahl (Favoriten), manuelle Eingabe, 7-Tage-Verlauf, Gewichts-Log
- CSV-Export (Mahlzeiten + Gewicht in einer Tabelle, z.B. für eine KI-Auswertung)
- **Optionale Accounts**: Login per E-Mail-Code (Magic Link), Daten synchronisieren über alle Geräte
- Installierbar als App (PWA), offline nutzbar

## Architektur
```
index.html            App (Vanilla JS, kein Build-Step)
vendor/supabase.js    supabase-js 2.117.2 (UMD, fest im Repo, offline gecacht)
api/analyze.js        Vercel-Serverfunktion: KI-Proxy für eingeloggte Nutzer
sw.js                 Service Worker (cacht nie /api/* und fremde Domains)
```

| | Ohne Account | Mit Account |
|---|---|---|
| Daten | nur `localStorage` dieses Geräts | `localStorage` als Offline-Cache + Supabase (Tabelle `user_data`, ein JSON pro User) |
| KI | eigener Groq-Key direkt an Groq | über `/api/analyze`, geteilter Server-Key |

**Sync:** sofort lokal speichern, dann nach ca. 1,5 s in die Cloud (last-write-wins über ein vom Server gesetztes `updated_at`). Offline-Änderungen werden nachgeholt. Fotos und der Groq-Key gehen nie in die Cloud. Beim Abmelden werden die Account-Daten vom Gerät gelöscht, in der Cloud bleiben sie erhalten.

**Sicherheit:** Row Level Security, jede Person kann nur ihre eigene Zeile lesen und schreiben. Im Client steht nur der öffentliche Publishable Key. Die Serverfunktion prüft jedes Login-Token, gibt Modell und Limits fest vor und hat ein Rate-Limit.

## Umgebungsvariablen (Vercel → Project → Settings → Environment Variables)
| Name | Pflicht | Inhalt |
|---|---|---|
| `GROQ_API_KEY` | ja | Groq-Key für alle eingeloggten Nutzer (geheim, nie ins Repo) |
| `SUPABASE_URL` | nein | Fallback im Code: `https://lfbodoaycnlritkkixav.supabase.co` |
| `SUPABASE_ANON_KEY` | nein | Fallback im Code: der öffentliche Publishable Key |

Nach dem Ändern von Env-Vars braucht es ein neues Deployment (ein `git push` reicht).

## Lokal starten
```
npx http-server . -p 5510
```
Ohne Account funktioniert alles lokal. `/api/analyze` läuft nur auf Vercel.

## Deployment
Jeder Push auf `main` deployt automatisch über Vercel.
