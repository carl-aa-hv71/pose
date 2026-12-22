// Pöse – bottar i ren kod.
// v1 = bottarna från första versionen (för jämförelse).
// v2 = nya bottar: värderar handen som "hur många drag behövs för att bli av med den",
//      räknar på gränsen i fas 1 och sparar trumf till när de gör nytta.
import { K } from './engine.js';
import { v4, v4rules } from './bot4.js';

const sameCard = (a, b) => a.s === b.s && a.r === b.r;

// ---------- gemensamt för fas 1 ----------
function winProb(r, pl, rem, pf) {
  const n = {}; pl.forEach(c => n[c.r] = (n[c.r] || 0) + 1);
  const prs = Object.keys(n).filter(k => n[k] > 1).map(Number), tp = prs.length ? Math.max(...prs) : 0;
  if (n[r] && r > tp) return pf * Math.pow(0.8, rem);           // startar/går in i fight
  if (tp) return 0;                                               // någon annan fight avgör
  const best = pl.length ? Math.max(...pl.map(c => c.r)) : 0;
  if (r <= best) return 0;
  const q = (15 - r) / 13, q3 = 1 - Math.pow(1 - q, 3);
  return Math.pow(1 - q3 * 0.85, rem);
}
function remainingAfter(g, i) {
  const S = g.S;
  return S.order.slice(S.oi + 1).filter(j => g.P(j).hand.length || S.pile.length).length;
}

// =====================================================================
// v1 – samma logik som i den första versionen
// =====================================================================
export const P1 = { t1: 10, t2: 16, w2: 0.7, w3: 0.45, hi: 0.2, cost: 0.2, ch: 0.35, fight: 1.15, lead: 0.35, block: 0.8 };
export const P1old = { ...P1, lead: 0, block: 0 };
export function play1P(g, i, Q = P1) {
    const S = g.S, h = [...g.P(i).hand].sort((a, b) => a.r - b.r);
    if (!h.length) return { chansa: true };
    const pl = S.plays.map(x => x.c), rem = remainingAfter(g, i);
    const got = g.P(i).won.length, w = got < Q.t1 ? 1 : got < Q.t2 ? Q.w2 : Q.w3;
    const cv = c => 1 + Math.max(0, c.r - 8) * Q.hi;
    const potV = (S.pot.reduce((a, x) => a + cv(x.c), 0) + rem) * w * (S.fight ? Q.fight : 1);
    const cost = r => (r - 8) * Q.cost, noise = () => (g.rng() - 0.5) * 0.4;
    const pfOf = rest => { const mx = rest.length ? Math.max(...rest.map(x => x.r)) : 2; return Math.min(0.9, Math.max(S.pile.length >= 2 ? 0.4 : 0.15, (mx - 2) / 12 + 0.1)); };
    let best = h[0], bv = -1e9;
    for (const c of h) {
      let v = winProb(c.r, pl, rem, pfOf(h.filter(x => x !== c))) * (potV + cv(c) * w) - cost(c.r) + noise();
      const match = pl.some(x => x.r === c.r), hi = pl.length ? Math.max(...pl.map(x => x.r)) : 0;
      // Kung/ess tidigt i rundan: andra hinner lägga samma och starta en fight om det. Spara det hellre.
      if (c.r >= 13 && rem > 0 && !match) v -= Q.lead * (c.r - 12) * rem;
      // Någon har lagt ett högt kort som jag inte kan slå men kan matcha: slåss för att blocka.
      if (match && c.r === hi && c.r >= 11) v += Q.block * (1 + (c.r - 11) * 0.5);
      if (v > bv) { bv = v; best = c; }
    }
    if (S.pile.length >= 2) {
      const pf = pfOf(h); let e = 0;
      for (let r = 2; r <= 14; r++) e += winProb(r, pl, rem, pf) * (potV + w);
      if (e / 13 - Q.ch + noise() > bv) return { chansa: true };
    }
    return { card: best };
}
export const v1 = {
  play1: (g, i) => play1P(g, i),
  spa(g, i) {
    const S = g.S, h = g.P(i).hand;
    const m = h.filter(c => g.canSpa(c)); if (!m.length) return null;
    const mine = S.stage === 'won' && S.winner === i;
    let c, pr;
    if (mine) { c = m.reduce((a, b) => b.r > a.r ? b : a); pr = 0.85; }
    else {
      c = m.reduce((a, b) => b.r < a.r ? b : a);
      if (c.r >= 11 || (S.stage === 'won' && c.r > 8)) return null;
      pr = S.pile.length <= 3 && c.r <= 9 ? 0.85 : c.r <= 6 ? 0.6 : c.r <= 8 ? 0.35 : 0.12;
    }
    return g.rng() < pr ? { card: c, mine } : null;
  },
  play2(g, i) {
    const S = g.S, h = g.P(i).hand, t = g.top(), TS = S.trumpSuit, moves = g.moves(i);
    const st = (S.stall || 0) > 6, sz = Math.min(1, h.length / 8);
    const kv = c => c.s === TS ? (3 + (c.r - 2) * 0.35) * sz : (c.r - 2) * 0.15 * sz;
    const pk = S.picked[i] || [];
    const sc = m => {
      let s = st && !t ? -m.length * 1.5 - m[0].r * 0.2 - (m[0].s === TS ? 2 : 0) : m.reduce((a, c) => a + 2 - kv(c), 0);
      if (S.table.length + 1 >= S.cnt) s += 4;
      if (m.length === h.length) s += 100;
      if (!t && m.some(c => pk.includes(K(c)))) s -= 4;
      return s + g.rng() * 1.2;
    };
    if ((S.stall || 0) > 10 && moves.length) return { cards: moves[Math.floor(g.rng() * moves.length)] };
    let best = null, bs = -1e9;
    for (const m of moves) { const s = sc(m); if (s > bs) { bs = s; best = m; } }
    if (t) {
      const pc = g.pickCards();
      const ps = Math.min(-0.5, -pc.reduce((a, c) => a + 2 - kv(c), 0)) - 1.5 - (st ? 6 : 0);
      if (!best || ps > bs) return null;
    }
    return best ? { cards: best } : null;
  },
};

// =====================================================================
// v2 – nya bottar
// =====================================================================

// Hur många "drag" behövs ungefär för att bli av med en hand i fas 2?
// Handen delas i stegar (kort i följd i samma färg). Varje stege kostar ungefär ett drag,
// låga stegar kostar mer (de kan bara läggas när man spelar ut), trumf och höga kort kostar
// mindre (de kan läggas på nästan vad som helst).
function handCost(h, TS, W) {
  if (!h.length) return 0;
  const bySuit = {};
  for (const c of h) (bySuit[c.s] = bySuit[c.s] || []).push(c.r);
  let cost = 0;
  for (const s in bySuit) {
    const rs = bySuit[s].sort((a, b) => a - b);
    let start = 0;
    for (let k = 1; k <= rs.length; k++) {
      if (k === rs.length || rs[k] !== rs[k - 1] + 1) {
        const lo = rs[start], hi = rs[k - 1], len = k - start;
        let c;
        if (s === TS) c = W.trump + (14 - hi) * 0.02;           // trumf: flexibel, nästan alltid spelbar
        else c = W.base + Math.max(0, 9 - hi) * W.low + Math.max(0, hi - 10) * -W.high;
        c += (len - 1) * W.extra;
        cost += c;
        start = k;
      }
    }
  }
  return cost;
}
export const W2 = { base: 1.0, low: 0.11, high: 0.08, trump: 0.55, extra: 0.12, close: 0.9, pick: 0.35, trumpPen: 0.35, leadTrump: 0.5 };

export const v2 = {
  // ---------------- fas 1 ----------------
  play1(g, i) {
    const S = g.S, h = [...g.P(i).hand].sort((a, b) => a.r - b.r);
    if (!h.length) return { chansa: true };
    const pl = S.plays.map(x => x.c), rem = remainingAfter(g, i);
    const got = g.P(i).won.length + (g.P(i).trump ? 1 : 0);
    // Värdet av ett kort i vunnen hög: viktigt för att klara gränsen (snitt 8, max 14),
    // låga kort (2–5) räknas men försvinner ofta med skiten, höga kort hjälper i fas 2.
    const need = got < 9 ? 1.15 : got < 12 ? 0.8 : got < 15 ? 0.45 : 0.15;
    const cardVal = c => need + (c.r <= 5 ? 0.15 : c.r >= 12 ? 0.35 : c.r >= 10 ? 0.1 : -0.15);
    const others = rem;   // ungefär ett kort till per spelare som lägger efter
    const potV = S.pot.reduce((a, x) => a + cardVal(x.c), 0) + others * (need + 0.05) + (S.fight ? 0.6 : 0);
    // Kostnad för att släppa ett kort ur handen: höga kort vinner framtida pottar.
    const keep = r => (r - 8) * 0.17;
    const pfOf = rest => {
      const mx = rest.length ? Math.max(...rest.map(x => x.r)) : 2;
      const base = (mx - 2) / 12 + 0.12;
      return Math.min(0.92, Math.max(S.pile.length >= 2 ? 0.42 : 0.15, base));
    };
    let best = h[0], bv = -1e9;
    for (const c of h) {
      const p = winProb(c.r, pl, rem, pfOf(h.filter(x => x !== c)));
      // Vinner jag behåller jag mitt eget kort, förlorar jag går det till någon annan.
      const v = p * (potV + cardVal(c)) - (1 - p) * 0.12 * (c.r >= 11 ? 2 : 1) - keep(c.r) + (g.rng() - 0.5) * 0.25;
      if (v > bv) { bv = v; best = c; }
    }
    if (S.pile.length >= 2) {
      const pf = pfOf(h); let e = 0;
      for (let r = 2; r <= 14; r++) e += winProb(r, pl, rem, pf) * (potV + need);
      if (e / 13 - 0.3 + (g.rng() - 0.5) * 0.25 > bv) return { chansa: true };
    }
    return { card: best };
  },

  spa(g, i) {
    const S = g.S, h = g.P(i).hand;
    const m = h.filter(c => g.canSpa(c)); if (!m.length) return null;
    const mine = S.stage === 'won' && S.winner === i;
    const got = g.P(i).won.length;
    if (mine) {
      // Egen pott: kortet hamnar i min hög och jag drar ett nytt. Bra så länge jag behöver kort,
      // men spara ess/kung på handen tidigt (de vinner fler pottar).
      const c = m.reduce((a, b) => (got < 12 ? b.r < a.r : b.r > a.r) ? b : a);
      if (c.r >= 13 && S.pile.length > 8 && got >= 6) return null;
      return g.rng() < 0.85 ? { card: c, mine: true } : null;
    }
    const c = m.reduce((a, b) => b.r < a.r ? b : a);
    if (c.r >= 10) return null;
    // Sista korten i högen: spä för att få dra – trumfkortet ger utspel i fas 2.
    if (S.pile.length <= 3 && c.r <= 9) return g.rng() < 0.9 ? { card: c } : null;
    // Annars: byt bort låga kort mot nya. Ger motståndaren ett kort, så bara när det lönar sig.
    const pr = c.r <= 4 ? 0.65 : c.r <= 6 ? 0.45 : 0.15;
    return g.rng() < pr ? { card: c } : null;
  },

  // ---------------- fas 2 ----------------
  play2(g, i, W = W2) {
    const S = g.S, h = g.P(i).hand, t = g.top(), TS = S.trumpSuit, moves = g.moves(i);
    if ((S.stall || 0) > 10 && moves.length) return { cards: moves[Math.floor(g.rng() * moves.length)] };
    const alive = g.alive().length;
    const base = handCost(h, TS, W);
    const minOpp = Math.min(...g.alive().filter(j => j !== i).map(j => g.P(j).hand.length));
    const pk = S.picked[i] || [];
    let best = null, bs = -1e9;
    for (const m of moves) {
      if (m.length === h.length) return { cards: m };              // går ut direkt
      const rest = h.filter(c => !m.some(x => sameCard(x, c)));
      let s = base - handCost(rest, TS, W);                        // hur mycket lättare handen blev
      const closes = S.table.length + 1 >= S.cnt;
      if (closes) s += W.close;                                    // jag får spela ut nästa gång
      if (!t) {                                                    // utspel
        if (m.some(c => pk.includes(K(c)))) s -= 0.6;              // spela inte direkt ut det jag nyss plockade
        if (m[0].s === TS) s -= W.leadTrump;                               // spela helst inte ut trumf
      } else if (m[0].s === TS && t.s !== TS) {
        // Att trumfa: dyrt tidigt, billigt när handen är liten eller bordet stängs.
        s -= (h.length > 6 ? W.trumpPen : W.trumpPen * 0.3) * (closes ? 0.4 : 1) + (m[0].r - 2) * 0.03;
      }
      // Duell på slutet: om motståndaren har få kort är tempo allt.
      if (alive === 2 && minOpp <= 2 && closes) s += 0.6;
      s += (g.rng() - 0.5) * 0.15;
      if (s > bs) { bs = s; best = m; }
    }
    if (t) {
      const pc = g.pickCards();
      const ps = base - handCost([...h, ...pc], TS, W) - W.pick - ((S.stall || 0) > 6 ? 3 : 0);
      if (!best || ps > bs) return null;
    }
    return best ? { cards: best } : null;
  },
};

// =====================================================================
// v3 – fas 2 med framåtblick: för varje möjligt drag spelas resten av partiet
// igenom många gånger i en snabb simulering (med gissade motståndarhänder),
// och draget som oftast undviker att bli Pöse väljs. Tidsbegränsad.
// =====================================================================
const SUI = { s: 0, h: 1, c: 2, d: 3 };
const enc = c => SUI[c.s] * 15 + c.r;
const suitOf = id => (id / 15) | 0, rankOf = id => id % 15;

function fastKv(id, ts) { const r = rankOf(id); return suitOf(id) === ts ? 3 + (r - 2) * 0.35 : (r - 2) * 0.15; }

function simMoves(hand, top, ts) {
  const ms = [];
  for (const c of hand) {
    if (top >= 0) {
      const cs = suitOf(c), tsu = suitOf(top);
      if (!(cs === tsu ? rankOf(c) > rankOf(top) : cs === ts)) continue;
    }
    let seq = [c]; ms.push(seq);
    for (;;) { const l = seq[seq.length - 1], nx = l + 1; if (rankOf(l) >= 14 || !hand.includes(nx)) break; seq = seq.concat(nx); ms.push(seq); }
  }
  return ms;
}

// Spelar resten av fas 2 med en enkel, snabb strategi. Returnerar förloraren.
function rollout(st, R) {
  const { n, ts } = st, hands = st.hands, out = st.out;
  let table = st.table, cnt = st.cnt, turn = st.turn, stall = st.stall, alive = out.filter(x => !x).length;
  const nextA = i => { for (let k = 1; k <= n; k++) { const j = (i + k) % n; if (!out[j]) return j; } return -1; };
  for (let steps = 0; steps < 1500; steps++) {
    if (alive <= 1) break;
    const h = hands[turn];
    const lastPl = table[table.length - 1], top = lastPl ? lastPl.c[lastPl.c.length - 1] : -1;
    const ms = simMoves(h, top, ts);
    let best = null, bs = -1e9;
    if (stall > 10 && ms.length) best = ms[(R() * ms.length) | 0];
    else for (const m of ms) {
      let s = 0; for (const c of m) s += 2 - fastKv(c, ts);
      if (table.length + 1 >= cnt) s += 4;
      if (m.length === h.length) s += 100;
      s += R() * 1.2;
      if (s > bs) { bs = s; best = m; }
    }
    let pick = false;
    if (table.length && stall <= 10) {
      // understa gruppen
      let g = 1; while (g < table.length) { const a = table[g - 1].c, b = table[g].c[0], la = a[a.length - 1]; if (suitOf(la) === suitOf(b) && rankOf(b) === rankOf(la) + 1) g++; else break; }
      let v = 0; for (let k = 0; k < g; k++) for (const c of table[k].c) v += 2 - fastKv(c, ts);
      const ps = Math.min(-0.5, -v) - 1.5;
      if (!best || ps > bs) pick = g;
    } else if (!best) pick = table.length ? 1 : false;
    if (pick) {
      const cs = []; for (let k = 0; k < pick; k++) cs.push(...table[k].c);
      table = table.slice(pick); h.push(...cs); stall++;
      cnt = alive;
      if (table.length && table.length >= cnt) { table = []; turn = nextA(turn); stall = 0; }
      else turn = nextA(turn);
      continue;
    }
    if (!best) { turn = nextA(turn); continue; }
    for (const c of best) h.splice(h.indexOf(c), 1);
    table = table.concat({ p: turn, c: best });
    if (!h.length) { out[turn] = true; alive--; stall = 0; if (alive <= 1) break; }
    if (table.length >= cnt) { table = []; cnt = alive; stall = 0; turn = out[turn] ? nextA(turn) : turn; }
    else turn = nextA(turn);
  }
  if (alive <= 1) return out.findIndex(x => !x);
  let worst = -1, wl = -1; for (let i = 0; i < n; i++) if (!out[i] && hands[i].length > wl) { wl = hands[i].length; worst = i; }
  return worst;
}

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export function mcPlay2(g, i, opts = {}) {
  const S = g.S, budget = opts.budget ?? 6, maxIt = opts.maxIt ?? 60;
  const moves = g.moves(i), t = g.top();
  if (!moves.length) return null;
  const h = g.P(i).hand;
  for (const m of moves) if (m.length === h.length) return { cards: m };
  // har alla bara plockat länge: lägg något, så att partiet inte snurrar i en loop
  if ((S.stall || 0) > 10) return { cards: moves[Math.floor(g.rng() * moves.length)] };
  const ts = SUI[S.trumpSuit];
  // kandidater: de bästa enligt v1-poäng + plocka
  const base = v1.play2(g, i);
  let cands = moves.map(m => ({ m, s: m.reduce((a, c) => a + 2 - fastKv(enc(c), ts), 0) + (S.table.length + 1 >= S.cnt ? 4 : 0) }));
  cands.sort((a, b) => b.s - a.s); cands = cands.slice(0, 6).map(x => x.m);
  const opts2 = cands.map(m => ({ m }));
  if (S.table.length) opts2.push({ pick: true });
  if (opts2.length === 1) return opts2[0].pick ? null : { cards: opts2[0].m };
  // okända kort = alla kort minus min hand, bordet och vända kort
  const known = new Set([...h.map(enc), ...S.table.flatMap(pl => pl.cards.map(enc)), ...S.goneCards.map(enc)]);
  const pool = [];
  for (let su = 0; su < 4; su++) for (let r = 2; r <= 14; r++) { const id = su * 15 + r; if (!known.has(id)) pool.push(id); }
  const need = g.alive().filter(j => j !== i).reduce((a, j) => a + g.P(j).hand.length, 0);
  if (pool.length !== need) return base;
  const R = g.rng, score = opts2.map(() => 0);
  const myHand = h.map(enc), tableE = S.table.map(pl => ({ p: pl.p, c: pl.cards.map(enc) }));
  const t0 = nowMs(); let it = 0;
  for (; it < maxIt; it++) {
    if (it >= 8 && nowMs() - t0 > budget) break;
    // gissa motståndarnas händer
    const pl = pool.slice();
    for (let k = pl.length - 1; k > 0; k--) { const j = (R() * (k + 1)) | 0; [pl[k], pl[j]] = [pl[j], pl[k]]; }
    const handsGuess = []; let p = 0;
    for (let j = 0; j < S.n; j++) {
      if (j === i) handsGuess.push(myHand);
      else { const c = g.P(j).out ? 0 : g.P(j).hand.length; handsGuess.push(pl.slice(p, p + c)); p += c; }
    }
    for (let o = 0; o < opts2.length; o++) {
      const hands = handsGuess.map(x => x.slice()), out = S.players.map(x => x.out);
      let table = tableE.map(x => ({ p: x.p, c: x.c.slice() })), cnt = S.cnt, turn, stall = S.stall || 0;
      const alive = out.filter(x => !x).length;
      const nextA = q => { for (let k = 1; k <= S.n; k++) { const j = (q + k) % S.n; if (!out[j]) return j; } return -1; };
      if (opts2[o].pick) {
        let gN = g.groups()[0];
        const cs = []; for (let k = 0; k < gN; k++) cs.push(...table[k].c);
        table = table.slice(gN); hands[i].push(...cs); stall++; cnt = alive;
        if (table.length && table.length >= cnt) table = [];
        turn = nextA(i);
      } else {
        const mm = opts2[o].m.map(enc);
        for (const c of mm) hands[i].splice(hands[i].indexOf(c), 1);
        table = table.concat({ p: i, c: mm });
        if (table.length >= cnt) { table = []; cnt = alive; turn = i; } else turn = nextA(i);
      }
      const loser = rollout({ n: S.n, ts, hands, out, table, cnt, turn, stall }, R);
      if (loser === i) score[o] += 1;
    }
  }
  let bo = 0;
  for (let o = 1; o < opts2.length; o++) if (score[o] < score[bo]) bo = o;
  if (opts.stats) opts.stats.push(it);
  return opts2[bo].pick ? null : { cards: opts2[bo].m };
}

// Svår bott: fas 1 som v1 (bäst i testerna), fas 2 med framåtblick.
// Fas 2: ska ett ensamt kort läggas och ett lägre i samma färg gör samma jobb, lägg det lägre.
// (Trumf 2 i stället för trumf 6: sexan är värd mer när den sedan är kvar i spelet.)
export function preferLow(g, i, res) {
  if (!res || !res.cards || res.cards.length !== 1) return res;
  const c = res.cards[0], t = g.top();
  const alt = g.moves(i).filter(m => m.length === 1 && m[0].s === c.s && m[0].r < c.r && (!t || g.beats(m[0], t)));
  if (!alt.length) return res;
  return { cards: [alt.reduce((a, b) => b[0].r < a[0].r ? b : a)[0]] };
}
export const v3old = { play1: (g, i) => play1P(g, i, P1old), spa: v1.spa, play2: (g, i) => mcPlay2(g, i) };
export const v3 = { play1: v1.play1, spa: v1.spa, play2: (g, i) => preferLow(g, i, mcPlay2(g, i)) };

// Nivåer som går att välja i lobbyn.
// Nivåer i lobbyn: lätt = förra svåra (v3), svår = nya (v4, se bot4.js).
export const BOTS = { v1, v3, v3old, v4, v4rules, latt: v3, svar: v4 };
