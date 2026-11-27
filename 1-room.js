// Single serverless endpoint. State lives in Upstash Redis (REST) or, locally, in memory.
const URL_ = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;
const mem = globalThis.__xomem || (globalThis.__xomem = new Map());
const LINES = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
const TTL = 6 * 3600;

async function load(code) {
  if (!URL_) { const v = mem.get(code); return v ? JSON.parse(v) : null; }
  const r = await fetch(`${URL_}/get/room:${code}`, { headers: { Authorization: `Bearer ${TOKEN}` } });
  const j = await r.json();
  return j.result ? JSON.parse(j.result) : null;
}
async function save(room) {
  const s = JSON.stringify(room);
  if (!URL_) { mem.set(room.code, s); return; }
  await fetch(`${URL_}/set/room:${room.code}?EX=${TTL}`, { method: 'POST', headers: { Authorization: `Bearer ${TOKEN}` }, body: s });
}
const rnd = n => Array.from({ length: n }, () => 'abcdefghijklmnopqrstuvwxyz0123456789'[Math.floor(Math.random() * 36)]).join('');
function winner(b) {
  for (const l of LINES) if (b[l[0]] && b[l[0]] === b[l[1]] && b[l[0]] === b[l[2]]) return { w: b[l[0]], line: l };
  return null;
}
function view(room, token) {
  const you = room.tokens.X === token ? 'X' : room.tokens.O === token ? 'O' : null;
  const r = winner(room.board);
  return { code: room.code, you, board: room.board, turn: room.turn, v: room.v,
    players: [!!room.tokens.X, !!room.tokens.O], winner: r ? r.w : null, line: r ? r.line : null,
    draw: !r && room.board.every(Boolean), scores: room.scores };
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    let b = req.body;
    if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = {}; } }
    b = b || {};
    const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
    if (req.method === 'GET') {
      const room = await load(String(q.code || '').toLowerCase());
      if (!room) return res.status(404).json({ error: 'Room not found' });
      return res.json(view(room, q.token));
    }
    const action = b.action;
    if (action === 'create') {
      let code, tries = 0;
      do { code = rnd(4).toUpperCase().replace(/[01OI]/g, 'X').toLowerCase(); } while (await load(code) && ++tries < 5);
      const token = rnd(16);
      const room = { code, board: Array(9).fill(null), turn: 'X', tokens: { X: token, O: null }, scores: { X: 0, O: 0, draws: 0 }, v: 1 };
      await save(room);
      return res.json({ token, ...view(room, token) });
    }
    const room = await load(String(b.code || '').toLowerCase());
    if (!room) return res.status(404).json({ error: 'Room not found' });
    if (action === 'join') {
      if (room.tokens.O) return res.status(409).json({ error: 'Room is full' });
      const token = rnd(16); room.tokens.O = token; room.v++;
      await save(room);
      return res.json({ token, ...view(room, token) });
    }
    const you = room.tokens.X === b.token ? 'X' : room.tokens.O === b.token ? 'O' : null;
    if (!you) return res.status(403).json({ error: 'Not in this room' });
    if (action === 'move') {
      const i = b.i;
      if (!room.tokens.O || winner(room.board) || room.board.every(Boolean) || room.turn !== you ||
          !Number.isInteger(i) || i < 0 || i > 8 || room.board[i]) return res.json(view(room, b.token));
      room.board[i] = you; room.turn = you === 'X' ? 'O' : 'X'; room.v++;
      const r = winner(room.board);
      if (r) room.scores[r.w]++; else if (room.board.every(Boolean)) room.scores.draws++;
      await save(room);
    } else if (action === 'rematch') {
      if (winner(room.board) || room.board.every(Boolean)) { room.board = Array(9).fill(null); room.turn = 'X'; room.v++; await save(room); }
    }
    return res.json(view(room, b.token));
  } catch (e) {
    return res.status(500).json({ error: 'Server error' });
  }
};
