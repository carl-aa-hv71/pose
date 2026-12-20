// Testar rummet utan nätverk: tre människor + bottar, ett helt parti med virtuell klocka.
import { RoomCore } from '../public/shared/roomcore.js';
import { makeClock, rng } from './vclock.js';

function run(seed, humans, bots, level) {
  const trng = rng(seed * 7 + 1);
  const clk = makeClock();
  const inbox = {};
  const room = new RoomCore('TESTA', { after: clk.after, cancel: clk.cancel, now: clk.now, rng: rng(seed), send: (cid, o) => { (inbox[cid] = inbox[cid] || []).push(o); } });
  for (let h = 1; h <= humans; h++) room.msg(h, { t: 'hello', token: 'tok' + h, name: 'Människa' + h });
  for (let b = 0; b < bots; b++) room.msg(1, { t: 'addbot', level });
  while (clk.step());
  const st = inbox[1].at(-1);
  if (st.room.seats.length !== humans + bots) throw new Error('fel antal platser');
  room.msg(1, { t: 'start' });
  // Människorna spelar enkelt: lägger första kortet, drar, vänder, lägger/plockar.
  let steps = 0, reconnected = false;
  while (clk.step()) {
    if (++steps > 400000) throw new Error('fastnade ' + (room.game && room.game.S.phase) + ' t=' + clk.now() + ' ' + (room.game && room.game.S.log.slice(-6).join(' | ')));
    for (let h = 1; h <= humans; h++) {
      const last = inbox[h] && inbox[h].at(-1); if (!last || !last.game) continue;
      const v = last.game; if (v.you == null) continue;
      if (v.phase === 1 && v.pile && v.hand.length < 3 && clk.now() % 3 === 0) room.msg(h, { t: 'act', a: { t: 'draw' } });
      if (v.phase === 1 && v.stage === 'play' && v.turn === v.you && v.hand.length) room.msg(h, { t: 'act', a: { t: 'play', k: v.hand[0].s + v.hand[0].r } });
      if (v.phase === 1 && v.stage === 'won' && v.winner === v.you && !v.split) room.msg(h, { t: 'act', a: { t: 'vand' } });
      if (v.phase === 2 && v.turn === v.you && !v.turning) {
        const pl = v.table[v.table.length - 1], top = pl ? pl.cards[pl.cards.length - 1] : null;
        const ok = c => !top || (c.s === top.s ? c.r > top.r : c.s === v.trumpSuit);
        const okc = v.hand.filter(ok), c = okc.length ? okc[Math.floor(trng() * okc.length)] : null;   // slumpvis lagligt kort, så att testet inte fastnar i en loop
        if (c) room.msg(h, { t: 'act', a: { t: 'lagg', ks: [c.s + c.r] } });
        else room.msg(h, { t: 'act', a: { t: 'plocka' } });
      }
    }
    // mitt i partiet: människa 2 tappar anslutningen och kommer tillbaka
    if (!reconnected && room.game && room.game.S.phase === 2 && humans >= 2) {
      room.close(2); room.msg(22, { t: 'hello', token: 'tok2', name: 'x' }); inbox[2] = inbox[22]; reconnected = true;
      room.seats[1].conn = 2; room.conns.set(2, 'tok2');
    }
    if (room.game && room.game.S.phase === 'end') break;
  }
  if (!room.game || room.game.S.phase !== 'end') throw new Error('inget slut');
  // Ingen fick se någon annans kort
  for (let h = 1; h <= humans; h++) for (const m of inbox[h] || []) if (m.game) {
    const v = m.game; if (v.hand && v.hands[v.you] !== v.hand.length) throw new Error('fel handstorlek i vyn');
  }
  room.destroy();
  return room.game.S.loser;
}

let ok = 0;
for (let k = 0; k < 40; k++) { const h = 1 + (k % 3); run(100 + k, h, Math.min(6 - h, 2 + (k % 4)), k % 2 ? 'svar' : 'latt'); ok++; }
// den som tappar anslutningen och inte kommer tillbaka blir Pöse
{
  const clk = makeClock(), inbox = {};
  const room = new RoomCore('TESTB', { after: clk.after, cancel: clk.cancel, now: clk.now, rng: rng(7), send: (cid, o) => { (inbox[cid] = inbox[cid] || []).push(o); } });
  room.msg(1, { t: 'hello', token: 'a', name: 'Anna' }); room.msg(2, { t: 'hello', token: 'b', name: 'Bertil' });
  room.msg(1, { t: 'addbot' }); for (let k = 0; k < 9; k++) room.msg(1, { t: 'addbot' });
  if (room.seats.length !== 6) throw new Error('maxgränsen 6 fungerar inte: ' + room.seats.length);
  room.msg(1, { t: 'start' });
  for (let k = 0; k < 50; k++) clk.step();
  room.close(2);
  const t0 = clk.now(); while (clk.step() && clk.now() - t0 < 16000 && room.game.S.phase !== 'end');
  if (room.game.S.phase !== 'end' || room.game.S.loser !== 1) throw new Error('Bertil blev inte Pöse vid tappad anslutning');
  console.log('tappad anslutning: ok, ' + room.game.S.log.at(-1));
}
console.log('rum-test ok:', ok, 'partier');
// den som redan har gått ut får tappa anslutningen utan att bli Pöse
{
  const clk = makeClock();
  const room = new RoomCore('TESTC', { after: clk.after, cancel: clk.cancel, now: clk.now, rng: rng(9), send: () => {} });
  room.msg(1, { t: 'hello', token: 'a', name: 'Anna' }); room.msg(2, { t: 'hello', token: 'b', name: 'Bertil' });
  room.msg(1, { t: 'addbot' }); room.msg(1, { t: 'addbot' }); room.msg(1, { t: 'start' });
  for (let k = 0; k < 50; k++) clk.step();
  room.game.S.players[1].out = true;   // som om Bertil redan gått ut
  room.close(2);
  const t0 = clk.now(); while (clk.step() && clk.now() - t0 < 16000);
  if (room.game.S.forfeit === 1) throw new Error('Bertil blev Pöse fast han redan var ute');
  room.msg(1, { t: 'leave' });
  console.log('ute och frånkopplad: ok');
}
// avvisat drag ger ändå ett nytt läge, och Pöse i rad räknas
{
  const clk = makeClock(); let sent = 0;
  const room = new RoomCore('TESTD', { after: clk.after, cancel: clk.cancel, now: clk.now, rng: rng(11), send: () => { sent++; } });
  room.msg(1, { t: 'hello', token: 'a', name: 'Anna' }); room.msg(1, { t: 'addbot' }); room.msg(1, { t: 'addbot' }); room.msg(1, { t: 'start' });
  for (let k = 0; k < 5; k++) clk.step();
  const before = sent; room.msg(1, { t: 'act', a: { t: 'play', k: 'XX' } }); clk.step();
  if (sent <= before) throw new Error('inget nytt läge efter avvisat drag');
  const ns = [];
  for (let g = 0; g < 3; g++) {
    room.game.S.phase = 'end'; room.game.S.loser = 0; ns.push(room.roomView(0).streak.n);
    room.msg(1, { t: 'start' });
  }
  if (ns.join() !== '1,2,3') throw new Error('fel räkning av Pöse i rad: ' + ns);
  console.log('avvisat drag och Pöse i rad: ok');
}
// citat och nytt spel
{
  const clk = makeClock(), got = [];
  const room = new RoomCore('TESTE', { after: clk.after, cancel: clk.cancel, now: clk.now, rng: rng(13), send: (cid, o) => got.push([cid, o]) });
  room.msg(1, { t: 'hello', token: 'a', name: 'Anna' }); room.msg(2, { t: 'hello', token: 'b', name: 'Bertil' }); room.msg(1, { t: 'addbot' }); room.msg(1, { t: 'start' });
  for (let k = 0; k < 20; k++) clk.step();
  got.length = 0; room.msg(2, { t: 'say', q: 3 }); room.msg(2, { t: 'say', q: 4 }); room.msg(2, { t: 'say', q: 99 });
  const says = got.filter(x => x[1].t === 'say');
  if (says.length !== 2 || says.some(x => x[1].p !== 1 || x[1].q !== 3)) throw new Error('citat fungerar inte: ' + JSON.stringify(says));
  const g1 = room.game; room.msg(2, { t: 'restart' });
  if (!room.game || room.game === g1 || room.game.S.forfeit != null) throw new Error('nytt spel startade inte');
  console.log('citat och nytt spel: ok');
}
// den som sitter efter förra Pösen börjar
{
  const clk = makeClock();
  const room = new RoomCore('TESTF', { after: clk.after, cancel: clk.cancel, now: clk.now, rng: rng(17), send: () => {} });
  room.msg(1, { t: 'hello', token: 'a', name: 'Anna' }); for (let k = 0; k < 3; k++) room.msg(1, { t: 'addbot' }); room.msg(1, { t: 'start' });
  for (const l of [1, 3, 0]) {
    room.game.S.phase = 'end'; room.game.S.loser = l; room.roomView(0);
    room.msg(1, { t: 'start' });
    const want = (l + 1) % 4;
    if (room.game.S.leader !== want) throw new Error('fel startspelare: ' + room.game.S.leader + ' i stället för ' + want);
  }
  console.log('startspelare efter Pöse: ok');
}
