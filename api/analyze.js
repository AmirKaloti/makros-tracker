// MAKROS — Serverfunktion für die KI-Analyse eingeloggter Nutzer (Vercel, Node).
// Hält den geteilten Groq-Key (Env-Var GROQ_API_KEY) und leitet nur geprüfte Anfragen weiter.
//
// Env-Vars (Vercel → Project → Settings → Environment Variables):
//   GROQ_API_KEY        Pflicht. Geheim. Niemals ins Repo.
//   SUPABASE_URL        optional (Fallback unten — öffentlich, steht auch in index.html)
//   SUPABASE_ANON_KEY   optional (Fallback unten — öffentlicher Publishable Key, geschützt durch RLS)
//
// Bewusst NICHT: service_role/secret key. Die Funktion prüft Tokens nur über den öffentlichen Auth-Endpoint.

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://lfbodoaycnlritkkixav.supabase.co';
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY || 'sb_publishable_xHDcno208WzCEc6-FlXKsw_4IUTJ-kg';

const MODEL = 'meta-llama/llama-4-scout-17b-16e-instruct';
const MAX_TOKENS = 400;
const MAX_BODY_BYTES = 1_500_000;   // ein 1024px-JPEG als Base64 liegt bei ~150–400 KB
const MAX_TEXT_CHARS = 4000;

// Best-Effort-Rate-Limit pro User (im Speicher der jeweiligen Server-Instanz)
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 8;
const hits = new Map();

function fail(res, status, message) {
  res.status(status).json({ error: message });
}

function rateLimited(userId) {
  const now = Date.now();
  const list = (hits.get(userId) || []).filter(t => now - t < RATE_WINDOW_MS);
  list.push(now);
  hits.set(userId, list);
  if (hits.size > 5000) hits.clear(); // Speicher nicht unbegrenzt wachsen lassen
  return list.length > RATE_MAX;
}

// Nur die erwartete Nachrichtenform durchlassen und alles andere verwerfen
function cleanMessages(messages) {
  if (!Array.isArray(messages) || messages.length !== 1) return null;
  const m = messages[0];
  if (!m || m.role !== 'user') return null;

  if (typeof m.content === 'string') {
    if (!m.content.trim() || m.content.length > MAX_TEXT_CHARS) return null;
    return [{ role: 'user', content: m.content }];
  }

  if (!Array.isArray(m.content) || m.content.length === 0 || m.content.length > 2) return null;
  const parts = [];
  let images = 0;
  for (const p of m.content) {
    if (p && p.type === 'text' && typeof p.text === 'string' && p.text.length <= MAX_TEXT_CHARS) {
      parts.push({ type: 'text', text: p.text });
    } else if (p && p.type === 'image_url' && p.image_url && typeof p.image_url.url === 'string'
               && /^data:image\/(jpeg|png|webp);base64,/.test(p.image_url.url)) {
      images++;
      parts.push({ type: 'image_url', image_url: { url: p.image_url.url } });
    } else {
      return null;
    }
  }
  if (images > 1) return null;
  return [{ role: 'user', content: parts }];
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return fail(res, 405, 'Nur POST ist erlaubt.');
  }

  const groqKey = process.env.GROQ_API_KEY;
  if (!groqKey) return fail(res, 503, 'Die KI ist auf dem Server noch nicht eingerichtet.');

  const len = Number(req.headers['content-length'] || 0);
  if (len > MAX_BODY_BYTES) return fail(res, 413, 'Das Foto ist zu groß.');

  // 1) Login prüfen
  const auth = String(req.headers.authorization || '');
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return fail(res, 401, 'Bitte melde dich an.');

  let userId;
  try {
    const r = await fetch(SUPABASE_URL + '/auth/v1/user', {
      headers: { apikey: SUPABASE_ANON_KEY, Authorization: 'Bearer ' + token }
    });
    if (!r.ok) return fail(res, 401, 'Deine Anmeldung ist abgelaufen. Bitte melde dich neu an.');
    const user = await r.json();
    userId = user && user.id;
  } catch (e) {
    return fail(res, 502, 'Die Anmeldung konnte gerade nicht geprüft werden. Bitte versuch es gleich noch einmal.');
  }
  if (!userId) return fail(res, 401, 'Bitte melde dich an.');

  if (rateLimited(userId)) {
    return fail(res, 429, 'Zu viele Analysen in kurzer Zeit. Bitte warte eine Minute.');
  }

  // 2) Anfrage prüfen
  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (e) { return fail(res, 400, 'Ungültige Anfrage.'); }
  }
  if (!body || typeof body !== 'object') return fail(res, 400, 'Ungültige Anfrage.');
  if (JSON.stringify(body).length > MAX_BODY_BYTES) return fail(res, 413, 'Das Foto ist zu groß.');

  const messages = cleanMessages(body.messages);
  if (!messages) return fail(res, 400, 'Ungültige Anfrage.');

  // 3) An Groq weiterleiten — Modell und Limits fest vorgegeben
  let g;
  try {
    g = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + groqKey },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: MAX_TOKENS,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages
      })
    });
  } catch (e) {
    return fail(res, 502, 'Die KI ist gerade nicht erreichbar. Bitte versuch es gleich noch einmal.');
  }

  if (!g.ok) {
    // Nur den Status loggen, niemals Inhalte (Fotos/Texte der Nutzer)
    console.error('groq status', g.status);
    if (g.status === 429) return fail(res, 429, 'Die KI ist gerade ausgelastet (gemeinsames Tageslimit). Bitte versuch es später noch einmal.');
    if (g.status === 413) return fail(res, 413, 'Das Foto ist zu groß.');
    return fail(res, 502, 'Die KI-Analyse ist fehlgeschlagen. Bitte versuch es noch einmal.');
  }

  let data;
  try { data = await g.json(); } catch (e) { return fail(res, 502, 'Die KI hat eine ungültige Antwort geliefert.'); }
  const content = data && data.choices && data.choices[0] && data.choices[0].message
    ? String(data.choices[0].message.content || '')
    : '';
  if (!content) return fail(res, 502, 'Die KI hat keine Antwort geliefert.');

  return res.status(200).json({ content });
};
