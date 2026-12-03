// XO (tic-tac-toe) endpoint.
const { load, save, rnd, newCode, cleanName, parse, fail } = require('./_store');
const LINES = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
const K = c => 'room:' + c;
const TURN_MS = 60 * 1000;
const firstPlayer = () => (Math.random() < 0.5 ? 'X' : 'O');
function winner(b) {
  for (const l of LINES) if (b[l[0]] && b[l[0]] === b[l[1]] && b[l[0]] === b[l[2]]) return { w: b[l[0]], line: l };
  return null;
}
const bothIn = r => !!(r.tokens.X && r.tokens.O);
const finished = r => !!(winner(r.board) || r.board.every(Boolean));
// Turn clock. When a turn runs out the turn passes to the other player: the board stays,
// nothing is forfeited, and the other player gets a fresh minute.
function tick(room, now) {
  if (!bothIn(room) || finished(room)) {
    if (room.deadline) { room.deadline = null; return true; }
    return false;
  }
  if (!room.deadline) { room.deadline = now + TURN_MS; return true; }
  if (now < room.deadline) return false;
  const from = room.turn;
  room.turn = from === 'X' ? 'O' : 'X';
  room.deadline = now + TURN_MS;
  room.passed = { from, at: now };
  room.v++;
  return true;
}
function view(room, token, now) {
  const you = room.tokens.X === token ? 'X' : room.tokens.O === token ? 'O' : null;
  const r = winner(room.board);
  const over = !!(r || room.board.every(Boolean));
  return { code: room.code, you, board: room.board, turn: room.turn, v: room.v,
    players: [!!room.tokens.X, !!room.tokens.O], names: room.names || {}, winner: r ? r.w : null, line: r ? r.line : null,
    draw: !r && room.board.every(Boolean), scores: room.scores,
    turnMs: TURN_MS, deadline: over ? null : (room.deadline || null), now: now || Date.now(),
    passed: room.passed || null };
}
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const { b, q } = parse(req);
    if (req.method === 'GET') {
      const room = await load(K(String(q.code || '').toLowerCase()));
      if (!room) return res.status(404).json({ error: 'Room not found' });
      const now = Date.now();
      if (tick(room, now)) await save(K(room.code), room);
      return res.json(view(room, q.token, now));
    }
    const action = b.action;
    if (action === 'create') {
      const code = await newCode('room:'), token = rnd(16);
      const room = { code, board: Array(9).fill(null), turn: 'X', deadline: null, passed: null,
        tokens: { X: token, O: null }, names: { X: cleanName(b.name), O: '' },
        scores: { X: 0, O: 0, draws: 0 }, v: 1 };
      await save(K(code), room);
      return res.json({ token, ...view(room, token) });
    }
    const room = await load(K(String(b.code || '').toLowerCase()));
    if (!room) return res.status(404).json({ error: 'Room not found' });
    if (action === 'join') {
      if (room.tokens.O) return res.status(409).json({ error: 'Room is full' });
      const token = rnd(16), now = Date.now();
      room.tokens.O = token; room.names = room.names || {}; room.names.O = cleanName(b.name);
      room.turn = firstPlayer();
      room.deadline = now + TURN_MS; room.passed = null; room.v++;
      await save(K(room.code), room);
      return res.json({ token, ...view(room, token, now) });
    }
    const you = room.tokens.X === b.token ? 'X' : room.tokens.O === b.token ? 'O' : null;
    if (!you) return res.status(403).json({ error: 'Not in this room' });
    const now = Date.now();
    let changed = tick(room, now);
    if (action === 'move') {
      const i = b.i;
      if (bothIn(room) && !finished(room) && room.turn === you &&
          Number.isInteger(i) && i >= 0 && i <= 8 && !room.board[i]) {
        room.board[i] = you; room.turn = you === 'X' ? 'O' : 'X'; room.passed = null;
        room.deadline = now + TURN_MS; room.v++; changed = true;
        const r = winner(room.board);
        if (r) { room.scores[r.w]++; room.deadline = null; }
        else if (room.board.every(Boolean)) { room.scores.draws++; room.deadline = null; }
      }
    } else if (action === 'rematch') {
      if (finished(room)) {
        room.board = Array(9).fill(null); room.turn = firstPlayer(); room.passed = null;
        room.deadline = now + TURN_MS; room.v++; changed = true;
      }
    }
    if (changed) await save(K(room.code), room);
    return res.json(view(room, b.token, now));
  } catch (e) {
    return fail(res, e);
  }
};
