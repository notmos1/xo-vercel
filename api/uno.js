// Uno endpoint: 2-4 players, original cards only (numbers, Skip, Reverse, Draw Two, Wild, Wild Draw Four), standard rules.
const { load, save, rnd, newCode, cleanName, parse, fail } = require('./_store');
const K = c => 'uno:' + c;
const COLORS = ['R', 'Y', 'G', 'B'];
function freshDeck() {
  const d = [];
  for (const c of COLORS) {
    d.push(c + '0');
    for (let n = 1; n <= 9; n++) d.push(c + n, c + n);
    for (const a of ['S', 'V', 'D']) d.push(c + a, c + a);
  }
  for (let i = 0; i < 4; i++) d.push('WW', 'WF');
  return d;
}
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const isWild = c => c[0] === 'W';
function canPlay(room, hand, card) {
  if (card === 'WW') return true;
  if (card === 'WF') return !hand.some(x => !isWild(x) && x[0] === room.color); // classic rule
  return card[0] === room.color || card[1] === room.top[1];
}
function draw(room, n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    if (!room.deck.length) {
      const keep = room.discard.pop();
      room.deck = shuffle(room.discard.map(c => c)); room.discard = [keep];
      if (!room.deck.length) break;
    }
    out.push(room.deck.pop());
  }
  return out;
}
const next = (room, from, steps = 1) => { const n = room.players.length; return ((from + room.dir * steps) % n + n) % n; };
function deal(room) {
  room.deck = shuffle(freshDeck()); room.discard = []; room.dir = 1; room.winner = null; room.drew = null;
  room.players.forEach(p => { p.hand = draw(room, 7); });
  let first;
  do { first = room.deck.pop(); if (!/^[RYGB][0-9]$/.test(first)) { room.deck.unshift(first); first = null; } } while (!first);
  room.discard.push(first); room.top = first; room.color = first[0];
  room.turn = Math.floor(Math.random() * room.players.length);
  room.status = 'playing'; room.log = ['Game started. ' + room.players[room.turn].name + ' goes first.'];
}
function view(room, token) {
  const me = room.players.findIndex(p => p.token === token);
  const mine = me >= 0 ? room.players[me].hand : [];
  const myTurn = room.status === 'playing' && me === room.turn;
  let playable = [];
  if (myTurn) mine.forEach((c, i) => { if (room.drew == null ? canPlay(room, mine, c) : (i === room.drew && canPlay(room, mine, c))) playable.push(i); });
  return { code: room.code, v: room.v, status: room.status, me, host: me === 0, turn: room.turn, dir: room.dir,
    players: room.players.map(p => ({ name: p.name, count: p.hand.length })), hand: mine, playable, top: room.top || null, color: room.color || null,
    deckCount: room.deck ? room.deck.length : 0, drew: myTurn && room.drew != null, winner: room.winner, wins: room.wins, log: (room.log || []).slice(-6) };
}
function advance(room, skip) { room.turn = next(room, room.turn, skip ? 2 : 1); room.drew = null; }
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
      const code = await newCode('uno:'), token = rnd(16), name = cleanName(b.name);
      const room = { code, status: 'lobby', players: [{ token, name, hand: [] }], wins: {}, v: 1, log: [] };
      await save(K(code), room);
      return res.json({ token, ...view(room, token) });
    }
    const room = await load(K(String(b.code || '').toLowerCase()));
    if (!room) return res.status(404).json({ error: 'Room not found' });
    if (action === 'join') {
      if (room.status !== 'lobby') return res.status(409).json({ error: 'Game already started' });
      if (room.players.length >= 4) return res.status(409).json({ error: 'Room is full (4 players)' });
      const token = rnd(16); room.players.push({ token, name: cleanName(b.name), hand: [] }); room.v++;
      await save(K(room.code), room);
      return res.json({ token, ...view(room, token) });
    }
    const me = room.players.findIndex(p => p.token === b.token);
    if (me < 0) return res.status(403).json({ error: 'Not in this room' });
    const P = room.players[me], myTurn = room.status === 'playing' && room.turn === me;
    let changed = false;
    const log = s => { room.log.push(s); if (room.log.length > 20) room.log.shift(); };
    if (action === 'start' && me === 0 && room.status === 'lobby' && room.players.length >= 2) { deal(room); changed = true; }
    else if (action === 'rematch' && me === 0 && room.status === 'over') { deal(room); changed = true; }
    else if (action === 'draw' && myTurn && room.drew == null) {
      const [c] = draw(room, 1);
      if (c) {
        P.hand.push(c); log(P.name + ' drew a card.');
        if (canPlay(room, P.hand, c)) room.drew = P.hand.length - 1; else advance(room, false);
      } else advance(room, false);
      changed = true;
    }
    else if (action === 'pass' && myTurn && room.drew != null) { advance(room, false); changed = true; }
    else if (action === 'play' && myTurn) {
      const i = b.i;
      if (Number.isInteger(i) && i >= 0 && i < P.hand.length && (room.drew == null || i === room.drew)) {
        const card = P.hand[i];
        const wild = isWild(card);
        if (canPlay(room, P.hand, card) && (!wild || COLORS.includes(b.color))) {
          P.hand.splice(i, 1); room.discard.push(card); room.top = card; room.color = wild ? b.color : card[0];
          const nm = { R: 'red', Y: 'yellow', G: 'green', B: 'blue' };
          const v = card[1], n = room.players.length;
          let desc = wild ? (card === 'WF' ? 'Wild Draw Four' : 'Wild') + ' (' + nm[room.color] + ')' : nm[card[0]] + ' ' + ({ S: 'Skip', V: 'Reverse', D: 'Draw Two' }[v] || v);
          log(P.name + ' played ' + desc + '.');
          if (P.hand.length === 1) log(P.name + ' says UNO!');
          if (P.hand.length === 0) {
            room.status = 'over'; room.winner = me; room.wins[P.name] = (room.wins[P.name] || 0) + 1; room.drew = null; log(P.name + ' wins!');
          } else {
            let skip = false;
            if (v === 'S' && !wild) skip = true;
            else if (v === 'V' && !wild) { room.dir *= -1; if (n === 2) skip = true; }
            else if (v === 'D' && !wild) { const t = next(room, me); room.players[t].hand.push(...draw(room, 2)); log(room.players[t].name + ' draws 2 and is skipped.'); skip = true; }
            else if (card === 'WF') { const t = next(room, me); room.players[t].hand.push(...draw(room, 4)); log(room.players[t].name + ' draws 4 and is skipped.'); skip = true; }
            advance(room, skip);
          }
          changed = true;
        }
      }
    }
    if (changed) { room.v++; await save(K(room.code), room); }
    return res.json(view(room, b.token));
  } catch (e) {
    return fail(res, e);
  }
};
