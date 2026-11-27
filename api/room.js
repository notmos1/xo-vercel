// XO (tic-tac-toe) endpoint.
const { load, save, rnd, newCode, cleanName, parse, fail } = require('./_store');
const LINES = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
const K = c => 'room:' + c;
function winner(b) {
  for (const l of LINES) if (b[l[0]] && b[l[0]] === b[l[1]] && b[l[0]] === b[l[2]]) return { w: b[l[0]], line: l };
  return null;
}
function view(room, token) {
  const you = room.tokens.X === token ? 'X' : room.tokens.O === token ? 'O' : null;
  const r = winner(room.board);
  return { code: room.code, you, board: room.board, turn: room.turn, v: room.v,
    players: [!!room.tokens.X, !!room.tokens.O], names: room.names || {}, winner: r ? r.w : null, line: r ? r.line : null,
    draw: !r && room.board.every(Boolean), scores: room.scores };
}
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const { b, q } = parse(req);
    if (req.method === 'GET') {
      const room = await load(K(String(q.code || '').toLowerCase()));
      if (!room) return res.status(404).json({ error: 'Room not found' });
      return res.json(view(room, q.token));
    }
    const action = b.action;
    if (action === 'create') {
      const code = await newCode('room:'), token = rnd(16);
      const room = { code, board: Array(9).fill(null), turn: 'X', tokens: { X: token, O: null }, names: { X: cleanName(b.name), O: '' },
        scores: { X: 0, O: 0, draws: 0 }, v: 1 };
      await save(K(code), room);
      return res.json({ token, ...view(room, token) });
    }
    const room = await load(K(String(b.code || '').toLowerCase()));
    if (!room) return res.status(404).json({ error: 'Room not found' });
    if (action === 'join') {
      if (room.tokens.O) return res.status(409).json({ error: 'Room is full' });
      const token = rnd(16); room.tokens.O = token; room.names = room.names || {}; room.names.O = cleanName(b.name); room.v++;
      await save(K(room.code), room);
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
      await save(K(room.code), room);
    } else if (action === 'rematch') {
      if (winner(room.board) || room.board.every(Boolean)) { room.board = Array(9).fill(null); room.turn = 'X'; room.v++; await save(K(room.code), room); }
    }
    return res.json(view(room, b.token));
  } catch (e) {
    return fail(res, e);
  }
};
