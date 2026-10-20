# MAKROS — KI-Kalorien-Tracker

## Was diese App macht
Mobile-first PWA. User macht ein Foto von seinem Essen, eine KI-Vision-API schätzt Kalorien und Makros (Protein, Kohlenhydrate, Fett), das Ergebnis wird in ein Tageslog eingetragen mit Fortschrittsanzeige gegen ein Kalorienziel. Dazu: Verlauf, Favoriten-Schnellauswahl, Gewichts-Log.

## Tech-Stack
- **Client**: Kern in `index.html` — Vanilla JS, kein Build-Step, kein Framework. Dazu `manifest.webmanifest`, `sw.js` (PWA), Icons und `vendor/supabase.js`.
- **Serverfunktion**: `api/analyze.js` (Vercel Node-Function, CommonJS) — Groq-Proxy für eingeloggte Nutzer.
- **Accounts + Cloud**: Supabase-Projekt `lfbodoaycnlritkkixav` (Region Frankfurt), Auth per Magic Link + 6-stelligem Code, eine Tabelle `public.user_data`.
- **Hosting**: Vercel-Projekt `makros-tracker` (Team `amir-kaloti`), Live-URL **https://makros-tracker.vercel.app**, verbunden mit GitHub `AmirKaloti/makros-tracker` — jeder Push auf `main` deployt automatisch. Die Vercel-CLI ist auf dem PC NICHT eingeloggt → nie `vercel deploy`, immer `git push`. (Alte Netlify-Instanz `caloricount.netlify.app` wird nicht mehr gepflegt.)
- **KI-Provider**: Groq API, Modell `meta-llama/llama-4-scout-17b-16e-instruct` (Vision-fähig)
- **`supabase-js`**: Version **2.117.2** UMD-Build, fest im Repo unter `vendor/supabase.js` (SHA-256 `59D39487C3589843B410322D8A3D562CE022ABA1E5CCB16898EF3FB2A0DA2ECD`, identisch auf jsDelivr und unpkg). Absichtlich kein CDN: offline nutzbar, keine fremde Laufzeit-Abhängigkeit. Update = neue Datei von `https://cdn.jsdelivr.net/npm/@supabase/supabase-js@<version>/dist/umd/supabase.js` + `CACHE` in `sw.js` hochzählen.
- **Icons**: `gen-icons.mjs` erzeugt die PNGs aus `icon-source.svg` (borgt sich `sharp` aus `../habit-tracker/node_modules`)

## Architektur: zwei Modi (Login ist optional)
| | **Ohne Account** (lokal) | **Mit Account** (Cloud) |
|---|---|---|
| Daten | `localStorage`-Keys `kcal_goal`, `makros_days`, `makros_favs`, `makros_weight` | Cache-Key `makros_acct_cache` = `{uid, email, data:{goal,days,favs,weights}, updated_at, dirty}` + Supabase-Zeile |
| KI | direkt an Groq mit eigenem Key (`groq_key`, nur auf dem Gerät) | `POST /api/analyze` mit Supabase-Access-Token, geteilter Server-Key |
| Startscreen | Home, wenn `groq_key` da | Home, wenn Account-Cache da |

Die beiden Speicherorte sind **bewusst getrennt**, damit nie Daten einer Person im Account einer anderen landen. Ohne Cache und ohne Key → `screen-welcome` (zwei Wege: Anmelden / ohne Account).

### Sync-Regeln (in `Cloud.push` / `Cloud.pull`, ausgelöst über `persist()`)
- `persist()` schreibt immer **sofort lokal**. Im Account-Modus: `dirty=true`, dann debounced (1,5 s) Upsert. Flush bei `visibilitychange: hidden`, Retry nach 20 s bei Fehler, erneuter Versuch beim `online`-Event.
- `persist({ sync: false })` = reine Geräte-Aufräumarbeit (alte Fotos entfernen) → kein Upload, kein Dirty-Flag. Wichtig, sonst würde jeder App-Start eine neuere Cloud-Version überschreiben.
- **Last-write-wins** über `updated_at`, das **der Server** per Trigger setzt (keine Handy-Uhren). `localVersion` zählt lokale Änderungen, damit ein laufender Upload keine neueren als gesichert markiert.
- Pull beim Start (`INITIAL_SESSION`), bei Rückkehr in die App und nach `online` — **nur wenn lokal nichts Ungesichertes liegt** (`dirty=false`). Sonst gewinnt lokal und wird hochgeladen.
- **Nie in die Cloud:** Foto-Thumbnails (`img`, werden in `cloudPayload()` entfernt; heutige Fotos bleiben beim Pull lokal erhalten) und `groq_key`.
- **Erster Login, brandneuer Account** (keine Zeile): liegen lokale Daten vor, kommt `confirm("Auf diesem Gerät sind lokale Daten (N Tage). In deinen Account übernehmen?")`. Ja → Upload, danach (erst nach Erfolg, `clearLocalAfterSync`) werden die lokalen Keys gelöscht. Nein → Account startet leer, lokale Daten bleiben unangetastet.
- **Account existiert schon** → Cloud gewinnt, keine Frage, lokale Daten des Geräts werden nicht vermischt.
- **Abmelden** (`logout`): Bestätigung → ausstehende Änderungen hochladen (sonst zweite Warnung) → `signOut({ scope: 'local' })` (nur dieses Gerät) → `makros_acct_cache` löschen → zurück in den lokalen Modus.
- **Sitzung abgelaufen** (SIGNED_OUT ohne Abmelden): Ansicht wechselt auf lokal, der Account-Cache bleibt verschlossen liegen, bis sich **dieselbe** Person wieder anmeldet. Ein anderer Account verwirft den alten Cache.
- `onAuthStateChange`-Callbacks werden per `setTimeout(0)` entkoppelt (laut Supabase-Doku keine Supabase-Aufrufe direkt im Callback). `signingInUid` verhindert doppelte Verarbeitung, weil Supabase einen Login oft zweimal meldet.
- Fehlt `vendor/supabase.js` oder schlägt `createClient` fehl → `sb = null`, App läuft im lokalen Modus, Konto-Karte zeigt „nicht verfügbar".

### Login-Flow
`signInWithOtp({ email, shouldCreateUser: true, emailRedirectTo: origin })` → Mail mit Link **und** 6-stelligem Code (`{{ .Token }}`). Code-Eingabe → `verifyOtp({ type: 'email' })`, Fallback `type: 'signup'`. Der Code ist wichtig, weil ein Magic Link in der installierten PWA (v.a. iOS) oft im normalen Browser statt in der App landet. Erneut senden frühestens nach 60 s (Supabase-Limit).

### Supabase-Konfiguration (vom User im Dashboard gesetzt)
- Tabelle `public.user_data(user_id uuid PK → auth.users on delete cascade, data jsonb, updated_at timestamptz)` + Check `pg_column_size(data) < 2 MB` + Trigger `user_data_touch` (setzt `updated_at = now()`).
- RLS an; Policies select/insert/update nur `(select auth.uid()) = user_id`, Rolle `authenticated`. `anon` hat keine Rechte, Löschen über die App ist nicht erlaubt.
- Auth → URL Configuration: Site URL `https://makros-tracker.vercel.app`, Redirect `https://makros-tracker.vercel.app/**`.
- Auth → Email Templates: **„Confirm signup" UND „Magic Link"** müssen `{{ .Token }}` enthalten (neue Nutzer bekommen beim ersten Mal „Confirm signup").
- Client nutzt den **Publishable Key** (`sb_publishable_…`, öffentlich, durch RLS geschützt). Der secret/service_role key kommt **nirgendwo** hin.

### Serverfunktion `api/analyze.js`
- Nur `POST`. Prüft das Bearer-Token per `GET {SUPABASE_URL}/auth/v1/user` (mit Publishable Key) → sonst 401.
- Lässt nur genau eine `user`-Nachricht durch (Text ≤ 4000 Zeichen oder Text + max. 1 Bild als `data:image/(jpeg|png|webp);base64`). Body max. 1,5 MB.
- Modell, `max_tokens` (400), Temperatur und `response_format` sind fest — der Client kann sie nicht überschreiben.
- Best-Effort-Rate-Limit 8 Anfragen/Minute/User (im Speicher der Instanz). Loggt nur Groq-Statuscodes, nie Inhalte. Antwort `{ content }` bzw. `{ error: "<deutsche Meldung>" }`.
- **Env-Vars in Vercel** (Project → Settings → Environment Variables): `GROQ_API_KEY` (Pflicht, geheim). `SUPABASE_URL` / `SUPABASE_ANON_KEY` sind optional — die öffentlichen Werte stehen als Fallback im Code.
- Tests liefen lokal mit simuliertem Supabase/Groq (25 Checks: 401/403-Fälle, Modell-Override, Body-Limits, fremde Bild-URLs, Rate-Limit, deutsche Fehler).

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
- **Drei Erfassungs-Modi** auf dem "Erfassen"-Screen (Segmented Control Foto/Text/Barcode):
  - **Foto**: Kamera ODER Galerie (zwei getrennte `<input type="file">`, eins mit `capture`). Bilder werden vor der KI-Analyse auf max. 1024px verkleinert (inkl. EXIF-Rotation via `createImageBitmap`) — Fix für den früheren Upload-Bug mit großen Handyfotos.
  - **Text**: Nutzer beschreibt sein Essen in Worten, Groq schätzt Nährwerte + Gramm (kein Foto).
  - **Barcode**: `BarcodeDetector`-API (Live-Kamera, primär Chrome/Android) + Fallback manuelle Nummerneingabe. Lookup über die kostenlose OpenFoodFacts-API v2 (`world.openfoodfacts.org/api/v2/product/{code}.json`, CORS ok). Kamera wird beim Verlassen/Moduswechsel sauber gestoppt (`stopBarcodeScan`, Tracks + Interval).
- **KI-Portionserkennung**: die KI schätzt auch die Portionsgröße in Gramm (Feld `grams`). Der Ergebnis-Screen hat statt des alten ×-Multiplikators einen **Gramm-Regler** — kcal/Makros skalieren linear über `perGram`-Basiswerte (`applyGrams`). Bei Barcode kommt die Basis aus den 100-g-Werten von OpenFoodFacts. Fällt `grams`=0 → Regler ausgeblendet, feste Werte.
- Gemeinsamer Groq-Aufruf `callGroq(messages)` für Foto (Vision) und Text; `buildResult(raw)` validiert die Antwort (Zahlen erzwungen, Name gekürzt, confidence-Whitelist).
- Tagesübersicht: kcal-Hero, Makro-Karten, Fortschrittsbalken (orange bei Zielüberschreitung)
- Mahlzeiten-Log: Liste mit Uhrzeit/**Menge**/Makros/kcal, Tap = Bearbeiten, ✕ = Löschen (confirm), ☆ = Favorit
- **Schnellauswahl**: Favoriten als Chips auf dem Home-Screen — ein Tap fügt die Mahlzeit ohne Foto hinzu; "Bearbeiten"-Modus zum Löschen von Favoriten
- Manuelle Eingabe ohne KI (Name, kcal, optional Menge g, P/C/F)
- **CSV-Export** (Button im Einstellungen-Screen, nur sichtbar wenn Mahlzeiten oder Gewicht da sind): **eine** Semikolon-getrennte Tabelle mit UTF-8-BOM (deutsches Excel). Spalte `Typ` = `Mahlzeit` oder `Gewicht`; Spalten Typ/Datum/Zeit/Name/Menge_g/kcal/Protein_g/Carbs_g/Fett_g/Gewicht_kg (Komma-Dezimal)/Kalorienziel. Zweck: einer KI zur Auswertung geben.
- **Konto** (Einstellungen-Screen, Karte ganz oben): ausgeloggt „Anmelden / Account erstellen" → `screen-login`; eingeloggt „Angemeldet als …", Sync-Status, „Abmelden", Groq-Key-Karte ausgeblendet.
- Mahlzeiten speichern jetzt ein Feld `grams` (optional; alte Einträge ohne grams funktionieren weiter)
- **Verlauf**: 7-Tage-Linienchart mit Ziellinie, Ø-Statistiken, aufklappbare Tagesliste; 60 Tage Historie (`makros_days`, keyed `YYYY-MM-DD`)
- **Gewichts-Log** (eigener Tab, bewusst minimal): Eintrag wann immer man will (Komma-Eingabe ok), aktuelle Zahl + Delta seit Start, SVG-Trend-Linie, Einträge löschbar. Ein Eintrag pro Tag (gleicher Tag überschreibt). Key `makros_weight`.
- **PWA**: installierbar (manifest + sw.js, Cache `makros-v2`, Cache-Strategie: navigate = network-first, Assets = cache-first inkl. `vendor/supabase.js`; `/api/*` und alle fremden Origins — Groq, Supabase, OpenFoodFacts — werden nie gecacht; nur `ok`-Antworten landen im Cache)
- Tageswechsel um Mitternacht wird erkannt (visibilitychange + Interval)
- **Fotos sind vergänglich**: Mahlzeiten-Thumbnails (144px JPEG) werden nur für den aktuellen Tag behalten und beim Tageswechsel gelöscht (`stripOldPhotos`) — bewusste Entscheidung des Users
- **Wasser-Tracker wurde entfernt** (User-Wunsch 2026-07-08) — nicht wieder einbauen

## Sicherheit / Robustheit
- XSS: alle in `innerHTML` interpolierten Strings laufen durch `esc()`
- localStorage-Quota: Thumbnails statt Vollbilder; bei vollem Speicher werden Fotos entfernt statt Daten zu verlieren
- Gewichts-Input ist `type="text"` + `inputmode="decimal"` — `type="number"` verwirft deutsche Komma-Eingaben ("82,5") beim programmatischen Setzen und auf manchen Tastaturen. Nicht zurückändern.
- Migration: Uralt-Keys (`meals_today` etc.) werden beim Start automatisch überführt; `water_today` wird gelöscht

## Bekannte Einschränkungen / offene Punkte
- **Supabase Free pausiert** das Projekt nach ca. 7 Tagen ohne Aktivität (im Dashboard wieder „Restore"). Lokal geht in der Zeit nichts verloren, der Sync holt nach.
- **Eingebauter Supabase-Mailversand ist stark begrenzt** (wenige Mails pro Stunde). Bei mehr Nutzern: eigenen SMTP-Dienst (z.B. Resend/Brevo) unter Auth → SMTP Settings eintragen.
- **Alle eingeloggten Nutzer teilen sich die kostenlose Groq-Quote** des Server-Keys. Das Rate-Limit pro User ist nur Best-Effort (pro Server-Instanz).
- Last-write-wins: Wer auf zwei Geräten gleichzeitig offline ändert, verliert die ältere der beiden Änderungen.
- Ohne Account: Groq-Key liegt im localStorage (client-only, nicht anders lösbar).
- Barcode-Live-Scan nur wo `BarcodeDetector` verfügbar ist (Chrome/Android, nicht iOS-Safari) — sonst greift die manuelle Nummerneingabe
- App-Sprache konsequent Deutsch

## Nutzer-Kontext
- User spricht Deutsch, ist Einsteiger — Schritte im UI-Klartext erklären (exakte Button-Namen)
- Nutzt die App praktisch nur auf dem Handy
- Bevorzugt kostenlose Lösungen, preissensibel bei API-Kosten
- Deployment-Workflow: `git push` auf `main` → Vercel deployt automatisch
