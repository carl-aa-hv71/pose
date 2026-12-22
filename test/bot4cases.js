// Kontrollfallen ur "Strategi för Pöse": vad reglerna i den svåra botten (v4) ska föreslå.
// Fas 1: fyra spelare och 25 % trumfchans i alla färger om inget annat står.
// Fas 2: hjärter är trumf och fyra spelare kvar om inget annat står. Simuleringen är avstängd här.
import { Game, ct } from '../public/shared/engine.js';
import { v4rules } from '../public/shared/bot4.js';
import { rng } from './vclock.js';

const P = s => { const m = s.match(/^([shcd])?(\d+|Kn|D|K|E)$/); const r = { Kn: 11, D: 12, K: 13, E: 14 }[m[2]] || +m[2]; return { s: m[1] || 'x', r }; };
const cards = (str, fill = 'shcd') => str.split(' ').filter(Boolean).map((x, k) => { const c = P(x); if (c.s === 'x') c.s = fill[k % fill.length]; return c; });
const show = d => !d ? 'plocka' : d.chansa ? 'chansa' : d.card ? ct(d.card) : d.cards ? d.cards.map(ct).join(' ') : JSON.stringify(d);

function game(n = 4) {
  const g = new Game(Array.from({ length: n }, (_, i) => ({ name: 'P' + i, bot: 'svar' })), { after: () => 0, cancel: () => {}, now: () => 0, rng: rng(7) });
  g._tc = { s: 0.25, h: 0.25, c: 0.25, d: 0.25 };
  return g;
}
function phase1(g, { hand, pot = [], plays = null, order, oi, pile = 20, fight = false, stage = 'play', turn = 0, winner = -1 }) {
  const S = g.S; S.phase = 1; S.stage = stage; S.turn = turn; S.winner = winner; S.fight = fight;
  S.order = order; S.oi = oi; S.pile = Array.from({ length: pile }, () => ({ s: 'c', r: 2 }));
  g.P(0).hand = hand; for (let j = 1; j < S.n; j++) g.P(j).hand = cards('2 3 4');
  S.pot = pot.map(x => ({ c: x.c, p: x.p, k: 'p' }));
  S.plays = plays || [];
}
const results = []; let fails = 0;
function check(nr, label, got, want) {
  const ok = got === want; if (!ok) fails++;
  results.push(`${ok ? 'OK ' : 'FEL'} ${String(nr).padStart(2)}  ${label}: ${got}${ok ? '' : '   (rätt: ' + want + ')'}`);
}
const B = v4rules;

// ---------- fas 1 ----------
{ const g = game(); phase1(g, { hand: cards('4 9 E'), order: [0, 1, 2, 3], oi: 0 }); check(1, 'Först ut, 4 9 E', show(B.play1(g, 0)), ct(cards('4 9 E')[0])); }
{ const g = game(); phase1(g, { hand: cards('8 D E'), order: [0, 1, 2, 3], oi: 0 }); check(2, 'Först ut, 8 D E', show(B.play1(g, 0)), 'chansa'); }
{ const g = game(); const pot = cards('5 9 K', 'cdh').map((c, k) => ({ c, p: k + 1 })); const h = cards('4 8 E');
  phase1(g, { hand: h, pot, plays: pot.map(x => ({ c: x.c, p: x.p })), order: [1, 2, 3, 0], oi: 3 }); check(3, 'Sist, potten 5 9 K, hand 4 8 E', show(B.play1(g, 0)), ct(h[2])); }
{ const g = game(); const pot = cards('3 6 10', 'cdh').map((c, k) => ({ c, p: k + 1 })); const h = cards('4 8 E');
  phase1(g, { hand: h, pot, plays: pot.map(x => ({ c: x.c, p: x.p })), order: [1, 2, 3, 0], oi: 3 }); check(4, 'Sist, potten 3 6 10, hand 4 8 E', show(B.play1(g, 0)), ct(h[0])); }
{ const g = game(); const pot = [{ c: P('c9'), p: 2 }, { c: P('d4'), p: 3 }]; const h = cards('5 9 E');
  phase1(g, { hand: h, pot, plays: pot.map(x => ({ c: x.c, p: x.p })), order: [2, 3, 0, 1], oi: 2 }); check(5, 'En efter dig, potten 9 4, hand 5 9 E', show(B.play1(g, 0)), ct(h[1])); }
{ const g = game(); const pot = cards('K K 7 3', 'cdhs').map((c, k) => ({ c, p: k % 2 ? 1 : 0 })); const h = cards('5 Kn E');
  phase1(g, { hand: h, pot, plays: [], order: [0, 1], oi: 0, fight: true }); g.S.fighters = [0, 1]; check(6, 'Först av två i slåss, potten K K 7 3, hand 5 Kn E', show(B.play1(g, 0)), ct(h[2])); }
{ const g = game(); const pot = cards('9 9 7 4 D', 'cdhsc').map((c, k) => ({ c, p: k === 4 ? 1 : k % 2 })); const h = cards('3 6 K');
  phase1(g, { hand: h, pot, plays: [{ c: pot[4].c, p: 1 }], order: [1, 0], oi: 1, fight: true }); g.S.fighters = [0, 1]; check(7, 'Sist i slåss mot dam, hand 3 6 K', show(B.play1(g, 0)), ct(h[2])); }
{ const g = game(); const h = cards('4 9 E'); phase1(g, { hand: h, pot: [{ c: P('cE'), p: 2 }], plays: [{ c: P('cE'), p: 2 }], order: [2, 3, 0, 1], oi: 1, pile: 1, turn: 3 });
  const d = B.spa(g, 0); check(8, 'Ett kort kvar i högen, ess i potten, hand 4 9 E', d ? 'spä ' + ct(d.card) : 'ingen spä', 'spä ' + ct(h[2])); }
{ const g = game(); const h = cards('9 K E'); const pot = cards('K 9 5', 'cdh').map((c, k) => ({ c, p: 0 }));
  phase1(g, { hand: h, pot, plays: [], order: [0, 1, 2, 3], oi: 4, pile: 15, stage: 'won', turn: -1, winner: 0 });
  const a = B.spa(g, 0); g.P(0).hand = g.P(0).hand.filter(c => c !== a.card); g.S.pot.push({ c: a.card, p: 0, k: 's' });
  const b = B.spa(g, 0); g.P(0).hand = g.P(0).hand.filter(c => c !== (b && b.card)); if (b) g.S.pot.push({ c: b.card, p: 0, k: 's' });
  const c = B.spa(g, 0);
  check(9, 'Vunnit pott K 9 5, hand 9 K E', [a, b, c].map(x => x ? ct(x.card) : '–').join(' sedan '), ct(h[1]) + ' sedan ' + ct(h[0]) + ' sedan –'); }
{ const g = game(); g._tc = { h: 0.5, c: 0.1, d: 0.25, s: 0.15 }; const h = [P('h9'), P('c9'), P('dKn')];
  phase1(g, { hand: h, pot: [{ c: P('sE'), p: 1 }], plays: [{ c: P('sE'), p: 1 }], order: [1, 2, 3, 0], oi: 3 });
  g.S.pot.push({ c: P('s3'), p: 2, k: 'p' }, { c: P('s4'), p: 3, k: 'p' }); g.S.plays.push({ c: P('s3'), p: 2 }, { c: P('s4'), p: 3 });
  check(10, 'Kan inte vinna, ♥9 ♣9 ♦Kn (♥50 ♣10 ♦25 %)', show(B.play1(g, 0)), '♣9'); }
{ const g = game(); const h = cards('6 10 D'); phase1(g, { hand: h, pot: [{ c: P('c6'), p: 3 }], plays: [{ c: P('c6'), p: 3 }], order: [3, 0, 1, 2], oi: 1, pile: 2 });
  const d = B.spa(g, 0); check(11, 'Två kort kvar, din tur, sexa i potten, hand 6 10 D', d ? 'spä ' + ct(d.card) : 'ingen spä', 'spä ' + ct(h[0])); }

// ---------- fas 2 ----------
function phase2(g, { hand, table, cnt = 4, opp = {}, outs = [] }) {
  const S = g.S; S.phase = 2; S.trumpSuit = 'h'; S.turn = 0; S.cnt = cnt; S.stall = 0;
  S.table = table.map(t => ({ p: t.p, cards: t.cards }));
  g.P(0).hand = hand;
  const used = new Set([...hand, ...S.table.flatMap(t => t.cards)].map(c => c.s + c.r));
  Object.values(opp).flat().forEach(c => used.add(c.s + c.r));
  const rest = []; for (const s of 'shcd') for (let r = 2; r <= 14; r++) if (!used.has(s + r)) rest.push({ s, r });
  S.known = Array.from({ length: S.n }, () => []);
  for (let j = 1; j < S.n; j++) {
    g.P(j).out = outs.includes(j);
    if (g.P(j).out) { g.P(j).hand = []; continue; }
    if (opp[j]) { g.P(j).hand = opp[j]; S.known[j] = opp[j].map(c => c.s + c.r); }
    else g.P(j).hand = rest.splice(0, 5);
  }
  S.goneCards = rest; S.gone = rest.length;
}
const H = s => s.split(' ').map(P);
const T = (...xs) => xs.map((x, k) => ({ p: 1 + (k % 3), cards: H(x) }));
{ const g = game(); phase2(g, { hand: H('h3 h9 d4 d8 s7'), table: T('c5', 'cKn') }); check(12, 'Bordet ♣5 ♣Kn (2 av 4)', show(B.play2(g, 0)), 'plocka'); }
{ const g = game(); phase2(g, { hand: H('h3 h9 d4 d8 s7'), table: T('c5', 'cKn', 'cD') }); check(13, 'Bordet ♣5 ♣Kn ♣D (3 av 4)', show(B.play2(g, 0)), '♥3'); }
{ const g = game(); phase2(g, { hand: H('h4 h9 hD c3 c4 d7 dKn'), table: T('s5', 'sKn') }); check(14, 'Bordet ♠5 ♠Kn (2 av 4), balans 0', show(B.play2(g, 0)), '♥4'); }
{ const g = game(); phase2(g, { hand: H('h9 hK d4 s8'), table: T('c5', 'h6') }); check(15, 'Bordet ♣5 ♥6 (2 av 4)', show(B.play2(g, 0)), 'plocka'); }
{ const g = game(); phase2(g, { hand: H('h9 hK d4 s8'), table: T('c5', 'cKn', 'h6') }); check(16, 'Bordet ♣5 ♣Kn ♥6 (3 av 4)', show(B.play2(g, 0)), '♥9'); }
{ const g = game(); phase2(g, { hand: H('s8 s9 sK h2 d3'), table: T('s6') }); check(17, 'Bordet ♠6 (1 av 4)', show(B.play2(g, 0)), '♠8 ♠9'); }
{ const g = game(); phase2(g, { hand: H('c4 c5 c6 d3 sKn h7'), table: [], opp: { 1: H('dD s5 h4') } }); check(18, 'Öppen gata, nästa har ♦D ♠5 ♥4', show(B.play2(g, 0)), '♣4 ♣5 ♣6'); }
{ const g = game(); phase2(g, { hand: H('cE d5'), table: [], cnt: 2, opp: { 1: H('c9 dK') }, outs: [2, 3] }); check(19, 'Två kvar, öppen gata, hand ♣E ♦5', show(B.play2(g, 0)), '♣E'); }
{ const g = game(); phase2(g, { hand: H('h6 h7 c3 s9'), table: [{ p: 1, cards: H('dK') }], cnt: 2, opp: { 1: H('c8 s4') }, outs: [2, 3] }); check(20, 'Två kvar, motståndaren lade ♦K', show(B.play2(g, 0)), '♥6 ♥7'); }

console.log(results.join('\n'));
console.log(fails ? `\n${fails} av 20 fel` : '\nAlla 20 kontrollfall rätt');
if (fails) process.exitCode = 1;
