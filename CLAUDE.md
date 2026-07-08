# MAKROS — KI-Kalorien-Tracker

## Was diese App macht
Mobile-first PWA. User macht ein Foto von seinem Essen, eine KI-Vision-API schätzt Kalorien und Makros (Protein, Kohlenhydrate, Fett), das Ergebnis wird in ein Tageslog eingetragen mit Fortschrittsanzeige gegen ein Kalorienziel. Dazu: Verlauf, Favoriten-Schnellauswahl, Gewichts-Log.

## Tech-Stack
- **Single-file App**: Kern in `index.html` — Vanilla JS, kein Build-Step, kein Framework. Dazu `manifest.webmanifest`, `sw.js` (PWA) und Icons.
- **Hosting**: Vercel, verbunden mit GitHub-Repo `AmirKaloti/makros-tracker` — jeder Push auf `main` deployt automatisch. (Alte Netlify-Instanz `caloricount.netlify.app` war manuelles Drag-and-Drop, wird nicht mehr gepflegt.)
- **KI-Provider**: Groq API, Modell `meta-llama/llama-4-scout-17b-16e-instruct` (Vision-fähig)
- **Persistenz**: alles im Browser via `localStorage` — kein Backend, keine Datenbank, kein User-Account
- **API-Key-Handling**: User gibt den Groq-Key einmalig beim ersten Start ein (Setup-Screen), Key wird in `localStorage` gespeichert und bei jedem API-Call direkt vom Client aus mitgeschickt (`Authorization: Bearer`)
- **Icons**: `gen-icons.mjs` erzeugt die PNGs aus `icon-source.svg` (borgt sich `sharp` aus `../habit-tracker/node_modules`)

## Warum Groq (Provider-Historie — wichtig falls Fehler wieder auftauchen)
1. **Anthropic API** zuerst versucht → verlangt kostenpflichtige Credits, User wollte das nicht → verworfen
2. **Google Gemini** versucht → free-tier Quota-Fehler ("limit: 0"), Google verlangt Kreditkarte auch für Gratis-Tier → verworfen
3. **Groq** → funktioniert, kein Billing nötig für Free Tier, unterstützt Vision. **Aktuelle Lösung.**

Falls Groq `model not found` oder Quota-Fehler wirft: zuerst auf der Groq-Console prüfen, ob sich der Modellname geändert hat.

## Design (Redesign 2026-07-08)
Minimalistisch, Schwarz + Lime — die frühere "Jarvis"-Terminal-Ästhetik (Scanlines, Glow, Monospace) ist bewusst raus.
- Farben: `--bg #0b0c0a` (fast schwarz), `--lime #9fe870`, Karten mit subtilem Gradient + 1px-Border `rgba(255,255,255,0.07)`, Radius 20px
- Fonts: `Instrument Serif` (kursiv) für Überschriften und große Zahlen, `Inter` für UI-Text
- Karten tragen kleine Index-Nummern ("01", "02") oben links
- Charts: dünne Lime-Linien (SVG, per JS generiert in `lineChart()`), gestrichelte Ziellinie
- Bottom-Navigation (Heute / Verlauf / Gewicht) + runder Lime-Scan-FAB unten rechts

## Implementierte Features
- Foto aufnehmen ODER aus Galerie wählen (zwei getrennte `<input type="file">`, eins mit `capture`)
- Bilder werden vor der KI-Analyse auf max. 1024px verkleinert (inkl. EXIF-Rotation via `createImageBitmap`) — Fix für den früheren Upload-Bug mit großen Handyfotos
- KI-Analyse via Groq; Antwort wird validiert (Zahlen erzwungen, Name gekürzt, confidence-Whitelist)
- Tagesübersicht: kcal-Hero, Makro-Karten, Fortschrittsbalken (orange bei Zielüberschreitung)
- Mahlzeiten-Log: Liste mit Uhrzeit/Makros/kcal, Tap = Bearbeiten, ✕ = Löschen (confirm), ☆ = Favorit
- **Schnellauswahl**: Favoriten als Chips auf dem Home-Screen — ein Tap fügt die Mahlzeit ohne Foto hinzu; "Bearbeiten"-Modus zum Löschen von Favoriten
- Manuelle Eingabe ohne Foto (Name, kcal, P/C/F)
- Portionsgrößen-Slider (0.25×–2×) auf dem Ergebnis-Screen
- **Verlauf**: 7-Tage-Linienchart mit Ziellinie, Ø-Statistiken, aufklappbare Tagesliste; 60 Tage Historie (`makros_days`, keyed `YYYY-MM-DD`)
- **Gewichts-Log** (eigener Tab, bewusst minimal): Eintrag wann immer man will (Komma-Eingabe ok), aktuelle Zahl + Delta seit Start, SVG-Trend-Linie, Einträge löschbar. Ein Eintrag pro Tag (gleicher Tag überschreibt). Key `makros_weight`.
- **PWA**: installierbar (manifest + sw.js, Cache-Strategie: navigate = network-first, Assets = cache-first; Groq-API-Calls werden nie gecacht)
- Tageswechsel um Mitternacht wird erkannt (visibilitychange + Interval)
- **Fotos sind vergänglich**: Mahlzeiten-Thumbnails (144px JPEG) werden nur für den aktuellen Tag behalten und beim Tageswechsel gelöscht (`stripOldPhotos`) — bewusste Entscheidung des Users
- **Wasser-Tracker wurde entfernt** (User-Wunsch 2026-07-08) — nicht wieder einbauen

## Sicherheit / Robustheit
- XSS: alle in `innerHTML` interpolierten Strings laufen durch `esc()`
- localStorage-Quota: Thumbnails statt Vollbilder; bei vollem Speicher werden Fotos entfernt statt Daten zu verlieren
- Gewichts-Input ist `type="text"` + `inputmode="decimal"` — `type="number"` verwirft deutsche Komma-Eingaben ("82,5") beim programmatischen Setzen und auf manchen Tastaturen. Nicht zurückändern.
- Migration: Uralt-Keys (`meals_today` etc.) werden beim Start automatisch überführt; `water_today` wird gelöscht

## Bekannte Einschränkungen / offene Punkte
- Kein Cross-Device-Sync — Daten rein lokal (neue Vercel-URL = neue Origin = leerer Speicher; Netlify-Daten wandern nicht mit)
- API-Key liegt im localStorage (bei client-only-Architektur nicht anders lösbar; nächster Schritt wäre ein Vercel-Serverless-Proxy)
- App-Sprache konsequent Deutsch

## Nutzer-Kontext
- User spricht Deutsch, ist Einsteiger — Schritte im UI-Klartext erklären (exakte Button-Namen)
- Nutzt die App praktisch nur auf dem Handy
- Bevorzugt kostenlose Lösungen, preissensibel bei API-Kosten
- Deployment-Workflow: `git push` auf `main` → Vercel deployt automatisch
