// Shared storage: Upstash Redis REST (Vercel env) or in-memory for local testing.
const URL_ = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const mem = globalThis.__gamemem || (globalThis.__gamemem = new Map());
const TTL = 6 * 3600;
async function load(key) {
  if (!URL_) { const v = mem.get(key); return v ? JSON.parse(v) : null; }
  const r = await fetch(`${URL_}/get/${key}`, { headers: { Authorization: `Bearer ${TOKEN}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.error) throw new Error('storage');
  return j.result ? JSON.parse(j.result) : null;
}
async function save(key, obj) {
  const s = JSON.stringify(obj);
  if (!URL_) { mem.set(key, s); return; }
  const r = await fetch(`${URL_}/set/${key}?EX=${TTL}`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: s });
  if (!r.ok) throw new Error('storage');
}
const rnd = n => Array.from({ length: n }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
const newCode = async prefix => { let c, t = 0; do { c = rnd(4).toUpperCase().replace(/[01OI]/g, 'X').toLowerCase(); } while (await load(prefix + c) && ++t < 5); return c; };
const cleanName = n => String(n || '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 14) || 'Player';
function parse(req) {
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
  const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
  return { b: b || {}, q };
}
const fail = (res, e) => e && e.message === 'storage'
  ? res.status(503).json({ error: 'The game server is busy or its free monthly limit is used up. Try again later.' })
  : res.status(500).json({ error: 'Server error' });
module.exports = { fail, load, save, rnd, newCode, cleanName, parse };
