// Pöse – svår bott (v4), byggd efter dokumentet "Strategi för Pöse".
// Fas 1: regler (potpoäng, värdeformel, spä, chansa, trumfkortet).
// Fas 2: regler + simulering (50 omgångar, marginal 8 av 50) med minne av allt som legat öppet.
// Botten läser bara offentlig information: sin egen hand, potten, bordet, vändhögen,
// antal kort hos andra och S.known (kort som alla har sett hamna hos en spelare).
import { K } from './engine.js';

const SI = { s: 0, h: 1, c: 2, d: 3 }, SL = ['s', 'h', 'c', 'd'];
const card = (s, r) => ({ s: SL[s], r });
const pc = x => { let n = 0; while (x) { x &= x - 1; n++; } return n; };
const lowBit = m => { if (!m) return -1; let r = 0; while (!(m & (1 << r))) r++; return r; };
const highBit = m => { if (!m) return -1; let r = 14; while (!(m & (1 << r))) r--; return r; };
const below = r => (1 << r) - 1;              // bitar för valörer under r
const above = r => ~((1 << (r + 1)) - 1);     // bitar för valörer över r
const runTop = (m, r) => { while (m & (1 << (r + 1))) r++; return r; };
const runStarts = m => m & ~(m << 1);          // första kortet i varje obruten stege

// ===================================================================== fas 1

const POT = r => r === 2 || r === 6 ? -1 : r <= 5 ? 0 : r <= 8 ? 1 : r <= 10 ? 2 : r <= 12 ? 3 : 4;
const DUMP = r => r <= 6 ? 2 : r <= 9 ? 1 : r === 10 ? 0 : r === 11 ? -1 : r === 12 ? -2 : r === 13 ? -4 : -6;
const FBONUS = n => n <= 3 ? 0 : n === 4 ? 4 : n === 5 ? 8 : 10;
// vinstchans när kortet blir högst hittills och fler ska lägga (kolumner: 3, 4, 5, 6 spelare)
const HI = { 14: [85, 75, 60, 45], 13: [50, 50, 35, 30], 12: [40, 30, 25, 20], 11: [30, 20, 20, 20], 10: [20, 20, 15, 15] };
const hiChance = (r, n) => { const col = Math.min(6, Math.max(3, n)) - 3; return (HI[r] ? HI[r][col] : r >= 7 ? 10 : 2) / 100; };
const FIGHT = r => (r === 14 ? 85 : r === 13 ? 55 : r === 12 ? 40 : r >= 10 ? 30 : r >= 7 ? 15 : 5) / 100;

function remainingAfter(g, i) {
  const S = g.S;
  return S.order.slice(S.oi + 1).filter(j => g.P(j).hand.length || S.pile.length).length;
}

// Trumfchans per färg: osedda kort i färgen delat med alla osedda kort.
function trumpChance(g, i) {
  if (g._tc) return su => g._tc[su] ?? 0.25;   // bara för kontrollfallen i testerna
  const S = g.S, seen = new Set();
  g.P(i).hand.forEach(c => seen.add(K(c)));
  S.pot.forEach(x => seen.add(K(x.c)));
  S.known.forEach(a => a.forEach(k => seen.add(k)));
  if (S.chq) seen.add(K(S.chq.c));
  const per = [0, 0, 0, 0]; let tot = 0;
  for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++) if (!seen.has(SL[s] + r)) { per[s]++; tot++; }
  return su => tot ? per[SI[su]] / tot : 0.25;
}
const trumpPrice = (c, tc) => c.r < 7 ? 0 : Math.min(8, 16 * tc(c.s) - 4);

// Vinstchans för ett kort med valören r som läggs nu.
function winChance(g, i, r, restHand) {
  const S = g.S, pl = S.plays.map(x => x.c.r), rem = remainingAfter(g, i), n = S.n;
  const hi = pl.length ? Math.max(...pl) : 0;
  if (S.fight) {
    if (rem === 0) {
      const cnt = {}; pl.forEach(x => cnt[x] = (cnt[x] || 0) + 1);
      const pair = Object.keys(cnt).some(k => cnt[k] > 1);
      if (r > hi && !pair) return 1;
      return r === hi ? 0.5 : 0;
    }
    if (r <= hi) return 0;
    return FIGHT(r) * (rem + 1 >= 3 ? 0.7 : 1);
  }
  const cnt = {}; pl.forEach(x => cnt[x] = (cnt[x] || 0) + 1);
  const pairs = Object.keys(cnt).filter(k => cnt[k] > 1).map(Number), tp = pairs.length ? Math.max(...pairs) : 0;
  if (cnt[r] && r > tp) {
    const best = restHand.length ? Math.max(...restHand.map(c => c.r)) : 0;
    const base = best === 14 ? 0.8 : best === 13 ? 0.5 : 0.4;
    return base * (1 - 0.05 * rem);
  }
  if (tp && r === tp) return 0.25;
  if (tp) return 0;
  if (r <= hi) return 0;
  return rem === 0 ? 1 : hiChance(r, n);
}

function potPoints(g) {
  const S = g.S;
  return S.pot.reduce((a, x) => a + POT(x.c.r), 0) + (S.fight ? FBONUS(S.n) : 0);
}

function chansaValue(g, i, pp) {
  const S = g.S;
  if (S.pile.length < 2) return -1e9;
  const h = g.P(i).hand, rem = remainingAfter(g, i);
  let wp;
  if (S.fight) {
    if (rem > 0) wp = 0.2;
    else { const hi = S.plays.length ? Math.max(...S.plays.map(x => x.c.r)) : 0; wp = Math.max(0, 14 - hi) / 13; }
  } else {
    // ligger det redan ett par vinner ett slumpkort inte
    const cnt = {}; S.plays.forEach(x => cnt[x.c.r] = (cnt[x.c.r] || 0) + 1);
    if (Object.values(cnt).some(v => v > 1)) wp = 0;
    else { let sum = 0; for (let r = 2; r <= 14; r++) sum += winChance(g, i, r, h); wp = sum / 13; }
  }
  return 1 + wp * pp;
}

function play1(g, i) {
  const S = g.S, h = [...g.P(i).hand].sort((a, b) => a.r - b.r);
  if (!h.length) return { chansa: true };
  // Först ut: lägg lägsta 2–6, annars chansa.
  if (!S.fight && !S.plays.length && S.pile.length > 5 && h.length === 3) {
    if (h[0].r <= 6) return { card: h[0] };
    return { chansa: true };
  }
  const tc = trumpChance(g, i), pp = potPoints(g);
  let best = null, bv = -1e9;
  for (const c of h) {
    const wp = winChance(g, i, c.r, h.filter(x => x !== c));
    const v = DUMP(c.r) + wp * (pp + 1.5 * POT(c.r)) - trumpPrice(c, tc) * (1 - wp);
    if (v > bv + 1e-9 || (Math.abs(v - bv) < 1e-9 && c.r < best.r)) { bv = v; best = c; }
  }
  if (chansaValue(g, i, pp) > bv) return { chansa: true };
  return { card: best };
}

function spa(g, i) {
  const S = g.S, h = g.P(i).hand;
  if (!S.pile.length || !S.pot.length) return null;
  const m = h.filter(c => g.canSpa(c)).sort((a, b) => a.r - b.r);
  if (!m.length) return null;
  const myTurn = S.stage === 'play' && S.turn === i;
  if (S.pile.length === 1) return { card: m[0], fast: true };
  if (S.pile.length === 2) {
    if (m[0].r <= 9 && (myTurn || m.length >= 2)) return { card: m[0], fast: true };
    return null;
  }
  const mine = S.stage === 'won' && S.winner === i;
  if (mine) {
    const lo = S.n >= 5 ? 2 : 3;
    const ok = m.filter(c => c.r >= lo && c.r <= 13);
    return ok.length ? { card: ok[ok.length - 1], mine: true } : null;
  }
  if (S.pile.length <= 3 && S.stage === 'won') return null;
  const tc = trumpChance(g, i);
  for (const c of m) {
    const t = tc(c.s), r = c.r;
    const ok = r <= 6 || (r <= 8 && t <= 0.30) || (r <= 10 && t <= 0.15) || (r <= 12 && t <= 0.10) || (r === 13 && t <= 0.075);
    if (ok) return { card: c };
  }
  return null;
}

// Chansat kort som passar i potten: lägg eller spä.
function chval(g, i, c) {
  const S = g.S, r = c.r, pl = S.plays.map(x => x.c.r), hi = pl.length ? Math.max(...pl) : 0;
  if (r >= 13) return 'lagg';
  if (S.fight) {
    if (r >= 11) return r > hi || pl.includes(r) ? 'lagg' : 'spa';
    if (r === 10) return pl.includes(r) ? 'lagg' : 'spa';
    return 'spa';
  }
  if (r >= 11) return 'lagg';
  if (r >= 7) return g.P(i).hand.some(x => x.r === 14) || hi >= 13 ? 'lagg' : 'spa';
  return remainingAfter(g, i) === 0 ? 'lagg' : 'spa';
}

// ===================================================================== fas 2: snabb modell
// st = { n, ts, m: Int32Array(n*4) färgmasker, out: Uint8Array(n), table: [{p,s,lo,hi}], cnt, turn, stall }

function cloneSt(st, R) { return { n: st.n, ts: st.ts, m: st.m.slice(), out: st.out.slice(), table: st.table.map(e => ({ ...e })), cnt: st.cnt, turn: st.turn, stall: st.stall, R: R || st.R }; }
const handSize = (st, p) => pc(st.m[p * 4]) + pc(st.m[p * 4 + 1]) + pc(st.m[p * 4 + 2]) + pc(st.m[p * 4 + 3]);
const aliveN = st => { let a = 0; for (let p = 0; p < st.n; p++) if (!st.out[p]) a++; return a; };
const nextA = (st, p) => { for (let k = 1; k <= st.n; k++) { const j = (p + k) % st.n; if (!st.out[j]) return j; } return -1; };
const topOf = st => st.table.length ? st.table[st.table.length - 1] : null;

function bottomGroup(st) {
  const t = st.table; if (!t.length) return 0;
  let g = 1; while (g < t.length && t[g].s === t[g - 1].s && t[g].lo === t[g - 1].hi + 1) g++;
  return g;
}
function sideRuns(st, p) { let n = 0; for (let s = 0; s < 4; s++) if (s !== st.ts) n += pc(runStarts(st.m[p * 4 + s])); return n; }
const trumpBal = (st, p) => pc(st.m[p * 4 + st.ts]) - sideRuns(st, p);

// låst: ingen annan levande spelare har ett lägre kort i färgen
function lockedFor(st, p, s, lo, exclude = -1, extraMask = null) {
  for (let q = 0; q < st.n; q++) {
    if (q === p || q === exclude || st.out[q]) continue;
    let mq = st.m[q * 4 + s]; if (extraMask && extraMask[q] != null) mq = extraMask[q];
    if (mq & below(lo)) return false;
  }
  return true;
}
function lockedRuns(st, p, s, mask, ownerMasks) {
  let starts = runStarts(mask), n = 0;
  while (starts) { const lo = lowBit(starts); starts &= starts - 1; if (lockedFor(st, p, s, lo, -1, ownerMasks)) n++; }
  return n;
}

// Alla lagliga drag: {s, lo, hi} där lo slår toppen (eller öppen gata) och hi är upp till stegens slut.
function legal(st, p) {
  const t = topOf(st), out = [];
  for (let s = 0; s < 4; s++) {
    const m = st.m[p * 4 + s]; if (!m) continue;
    let can = m;
    if (t) { if (s === t.s) can = m & above(t.hi); else if (s === st.ts && t.s !== st.ts) can = m; else can = 0; }
    while (can) { const lo = lowBit(can); can &= can - 1; const top = runTop(m, lo); for (let hi = lo; hi <= top; hi++) out.push({ s, lo, hi }); }
  }
  return out;
}
const whole = (st, p, s, lo) => ({ s, lo, hi: runTop(st.m[p * 4 + s], lo) });
const goesOut = (st, p, mv) => { const sz = handSize(st, p); return mv.hi - mv.lo + 1 === sz; };

// Regelns drag. Returnerar {s,lo,hi} eller {pick:true}.
function ruleMove(st, p) {
  const ts = st.ts, t = topOf(st), alive = aliveN(st), base = p * 4;
  // går ut med ett drag: hela handen är en enda stege som får läggas
  { let su = -1, k = 0; for (let s = 0; s < 4; s++) if (st.m[base + s]) { su = s; k++; }
    if (k === 1) { const m = st.m[base + su]; if (pc(runStarts(m)) === 1) { const lo = lowBit(m);
      if (!t || (su === t.s ? lo > t.hi : su === ts)) return { s: su, lo, hi: highBit(m) }; } } }
  if (st.stall > 16) {
    // Loopbrytare: efter 16 plockningar i rad läggs lägsta möjliga kort; efter 30 ett slumpat
    // lagligt drag, så att partiet garanterat tar sig ur en loop.
    const mv = legal(st, p);
    if (mv.length) {
      if (st.stall > 30 && st.R) return mv[(st.R() * mv.length) | 0];
      let b = mv[0]; for (const x of mv) if (x.lo < b.lo) b = x; return { s: b.s, lo: b.lo, hi: b.lo };
    }
  }
  const needMore = st.cnt - st.table.length > 1;
  if (alive === 2 && !(t && needMore)) return duelMove(st, p);
  if (!t) return leadMove(st, p);
  const closes = st.table.length + 1 >= st.cnt;
  const tm = st.m[base + ts];
  if (t.s !== ts) {
    const follow = st.m[base + t.s] & above(t.hi);
    if (follow) return whole(st, p, t.s, lowBit(follow));
    if (tm) {
      if (closes || trumpBal(st, p) >= 0) { const lo = lowBit(tm); return { s: ts, lo, hi: lo }; }
      return { pick: true };
    }
    return { pick: true };
  }
  const higher = tm & above(t.hi);
  if (higher) {
    if (closes || trumpBal(st, p) >= 2) { const lo = lowBit(higher); return { s: ts, lo, hi: lo }; }
  }
  return { pick: true };
}

function leadMove(st, p) {
  const ts = st.ts, base = p * 4, nx = nextA(st, p);
  let side = 0; for (let s = 0; s < 4; s++) if (s !== ts) side |= st.m[base + s];
  if (!side) { const lo = lowBit(st.m[base + ts]); return { s: ts, lo, hi: lo }; }
  let best = null, bs = 1e9, blen = 0;
  for (let s = 0; s < 4; s++) {
    if (s === ts) continue;
    const m = st.m[base + s]; let starts = runStarts(m);
    while (starts) {
      const lo = lowBit(starts); starts &= starts - 1; const hi = runTop(m, lo);
      let sc = lo;
      const nm = nx >= 0 ? st.m[nx * 4 + s] : 0;
      if (nm & above(hi)) sc += 3;
      if (lockedFor(st, p, s, lo)) sc -= 5;
      if (nx >= 0 && !nm) sc -= 10;
      if (nx >= 0) {
        // får nästa spelare fler låsta drag i färgen om hen plockar upp mitt drag?
        let add = 0; for (let r = lo; r <= hi; r++) add |= 1 << r;
        const others = {}; others[p] = m & ~add;
        const before = lockedRuns(st, nx, s, nm, others), after = lockedRuns(st, nx, s, nm | add, others);
        if (after > before) sc -= 5;
      }
      const len = hi - lo + 1;
      if (sc < bs || (sc === bs && len > blen)) { bs = sc; best = { s, lo, hi }; blen = len; }
    }
  }
  return best;
}

function duelMove(st, p) {
  const ts = st.ts, base = p * 4, t = topOf(st), o = nextA(st, p), ob = o * 4;
  const oTrump = st.m[ob + ts];
  if (t) {
    // svara: slå om det går, följ färg först, annars trumf; lägsta som räcker och hela stegen därifrån
    const follow = st.m[base + t.s] & above(t.hi);
    if (follow) return whole(st, p, t.s, lowBit(follow));
    if (t.s !== ts && st.m[base + ts]) return whole(st, p, ts, lowBit(st.m[base + ts]));
    return { pick: true };
  }
  const moves = [];
  for (let s = 0; s < 4; s++) {
    const m = st.m[base + s]; let starts = runStarts(m);
    while (starts) {
      const lo = lowBit(starts); starts &= starts - 1; const hi = runTop(m, lo);
      const safe = s === ts ? !(oTrump & above(hi)) : !(st.m[ob + s] & above(hi)) && !oTrump;
      moves.push({ s, lo, hi, safe, trump: s === ts });
    }
  }
  const order = (a, b) => (a.trump - b.trump) || (a.lo - b.lo);
  const unsafe = moves.filter(x => !x.safe);
  if (unsafe.length <= 1) {
    const safe = moves.filter(x => x.safe).sort(order);
    const x = safe.length ? safe[0] : unsafe[0];
    return { s: x.s, lo: x.lo, hi: x.hi };
  }
  const side = moves.filter(x => !x.trump);
  if (side.length) {
    const noFollow = side.filter(x => !(st.m[ob + x.s] & above(x.hi))).sort(order);
    const x = noFollow.length ? noFollow[0] : side.sort(order)[0];
    return { s: x.s, lo: x.lo, hi: x.hi };
  }
  const x = moves.sort(order)[0];
  return { s: x.s, lo: x.lo, hi: x.hi };
}

// Utför ett drag i modellen.
function apply(st, p, mv) {
  if (mv.pick) {
    const g = bottomGroup(st);
    for (let k = 0; k < g; k++) { const e = st.table[k]; for (let r = e.lo; r <= e.hi; r++) st.m[p * 4 + e.s] |= 1 << r; }
    st.table = st.table.slice(g); st.stall++; st.cnt = aliveN(st);
    if (st.table.length && st.table.length >= st.cnt) { st.table = []; st.stall = 0; st.cnt = aliveN(st); }
    st.turn = nextA(st, p);
    return;
  }
  for (let r = mv.lo; r <= mv.hi; r++) st.m[p * 4 + mv.s] &= ~(1 << r);
  st.table.push({ p, s: mv.s, lo: mv.lo, hi: mv.hi });
  if (!handSize(st, p)) { st.out[p] = 1; st.stall = 0; }
  if (aliveN(st) <= 1) return;
  if (st.table.length >= st.cnt) { st.table = []; st.cnt = aliveN(st); st.stall = 0; st.turn = st.out[p] ? nextA(st, p) : p; }
  else st.turn = nextA(st, p);
}

function rollout(st, R, maxSteps = 600) {
  for (let k = 0; k < maxSteps && aliveN(st) > 1; k++) {
    const p = st.turn;
    let mv;
    if (R() < 0.15) {
      const l = legal(st, p), n = l.length + (st.table.length ? 1 : 0);
      if (!n) mv = { pick: true };
      else { const x = (R() * n) | 0; mv = x < l.length ? l[x] : { pick: true }; }
      if (mv.pick && !st.table.length) mv = l[0];
    } else mv = ruleMove(st, p);
    if (!mv) mv = st.table.length ? { pick: true } : legal(st, p)[0];
    apply(st, p, mv);
  }
  if (aliveN(st) <= 1) { for (let p = 0; p < st.n; p++) if (!st.out[p]) return p; return -1; }
  let worst = -1, wl = -1; for (let p = 0; p < st.n; p++) if (!st.out[p]) { const h = handSize(st, p); if (h > wl) { wl = h; worst = p; } }
  return worst;
}

const nowMs = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

// Liten snabb slump för simuleringen (samma slump för alla alternativ i en omgång).
function mulberry(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// Bygg modellen från spelet, med motståndarnas okända kort utdelade slumpmässigt.
function buildSt(g, i, R) {
  const S = g.S, n = S.n, ts = SI[S.trumpSuit], m = new Int32Array(n * 4), out = new Uint8Array(n);
  const used = new Set();
  const put = (p, c) => { m[p * 4 + SI[c.s]] |= 1 << c.r; used.add(K(c)); };
  g.P(i).hand.forEach(c => put(i, c));
  S.table.forEach(pl => pl.cards.forEach(c => used.add(K(c))));
  S.goneCards.forEach(c => used.add(K(c)));
  const need = [];
  for (let j = 0; j < n; j++) {
    out[j] = g.P(j).out ? 1 : 0;
    if (j === i || out[j]) { need.push(0); continue; }
    const kn = S.known[j];
    kn.forEach(k => { m[j * 4 + SI[k[0]]] |= 1 << +k.slice(1); used.add(k); });
    need.push(g.P(j).hand.length - kn.length);
  }
  const pool = [];
  for (let s = 0; s < 4; s++) for (let r = 2; r <= 14; r++) if (!used.has(SL[s] + r)) pool.push(s * 15 + r);
  const total = need.reduce((a, b) => a + b, 0);
  if (total !== pool.length || need.some(x => x < 0)) return null;
  for (let k = pool.length - 1; k > 0; k--) { const j = (R() * (k + 1)) | 0; [pool[k], pool[j]] = [pool[j], pool[k]]; }
  let q = 0;
  for (let j = 0; j < n; j++) for (let k = 0; k < need[j]; k++) { const id = pool[q++]; m[j * 4 + ((id / 15) | 0)] |= 1 << (id % 15); }
  const table = S.table.map(pl => ({ p: pl.p, s: SI[pl.cards[0].s], lo: pl.cards[0].r, hi: pl.cards[pl.cards.length - 1].r }));
  return { n, ts, m, out, table, cnt: S.cnt, turn: i, stall: S.stall || 0, R };
}

// Alternativ för simuleringen.
function alternatives(st, p) {
  const ts = st.ts, base = p * 4, t = topOf(st), alts = [];
  const add = x => { if (!alts.some(a => a.pick === x.pick && a.s === x.s && a.lo === x.lo && a.hi === x.hi)) alts.push(x); };
  if (!t) {
    for (let s = 0; s < 4; s++) {
      const m = st.m[base + s]; let starts = runStarts(m);
      while (starts) { const lo = lowBit(starts); starts &= starts - 1; add({ s, lo, hi: runTop(m, lo) }); if (s === ts) add({ s, lo, hi: lo }); }
    }
    return alts;
  }
  add({ pick: true });
  const follow = st.m[base + t.s] & above(t.hi);
  if (follow) { const lo = lowBit(follow); add({ s: t.s, lo, hi: lo }); add(whole(st, p, t.s, lo)); }
  const tm = t.s === ts ? st.m[base + ts] & above(t.hi) : st.m[base + ts];
  if (tm && t.s !== ts) { const lo = lowBit(tm); add({ s: ts, lo, hi: lo }); add(whole(st, p, ts, lo)); }
  if (t.s !== ts) {
    let starts = runStarts(st.m[base + t.s]) & above(t.hi);
    while (starts) { const lo = lowBit(starts); starts &= starts - 1; add(whole(st, p, t.s, lo)); }
  }
  return alts;
}

const same = (a, b) => (a.pick && b.pick) || (!a.pick && !b.pick && a.s === b.s && a.lo === b.lo && a.hi === b.hi);
const toCards = mv => { const cs = []; for (let r = mv.lo; r <= mv.hi; r++) cs.push(card(mv.s, r)); return cs; };

export function play2(g, i, opts = {}) {
  const S = g.S, R = g.rng;
  const st0 = buildSt(g, i, R);
  if (!st0) return fallback(g, i);
  const rule = ruleMove(st0, i);
  if (!rule) return fallback(g, i);
  if (!rule.pick && goesOut(st0, i, rule)) return { cards: toCards(rule) };
  if (opts.noSim || (S.stall || 0) > 16) return rule.pick ? null : { cards: toCards(rule) };   // i en loop: regeln direkt
  const alts = alternatives(st0, i);
  if (!alts.some(a => same(a, rule))) alts.push(rule);
  if (alts.length <= 1) return rule.pick ? null : { cards: toCards(rule) };
  const N = opts.iters ?? 50, loss = alts.map(() => 0), budget = opts.budget ?? 12, t0 = nowMs();
  let it = 0;
  for (; it < N; it++) {
    // tidsgräns: minst 16 omgångar, sedan högst ~12 ms totalt (marginalen skalas med antalet omgångar)
    if (it >= 16 && nowMs() - t0 > budget) break;
    const st = buildSt(g, i, R); if (!st) break;
    const seed = (R() * 4294967296) >>> 0;
    for (let a = 0; a < alts.length; a++) {
      const r2 = mulberry(seed), x = cloneSt(st, r2);
      apply(x, i, alts[a]);
      if (x.out[i]) continue;
      if (rollout(x, r2) === i) loss[a]++;
    }
  }
  const ri = alts.findIndex(a => same(a, rule));
  let bi = ri;
  for (let a = 0; a < alts.length; a++) if (loss[a] < loss[bi]) bi = a;
  const margin = (opts.margin ?? 8) * it / 50;
  const pickIt = it && loss[bi] <= loss[ri] - margin ? alts[bi] : rule;
  if (opts.stats) opts.stats.push({ alts: alts.length, loss: loss.slice(), ri, bi });
  return pickIt.pick ? null : { cards: toCards(pickIt) };
}

function fallback(g, i) {
  const ms = g.moves(i);
  if (!ms.length) return null;
  let b = ms[0]; for (const m of ms) if (m.length === 1 && m[0].r < b[0].r) b = m;
  return g.top() ? null : { cards: b.length > 1 ? [b[0]] : b };
}

// Regelförslag utan simulering (för kontrollfall och jämförelser).
export const play2Rules = (g, i) => play2(g, i, { noSim: true });
export const v4 = { play1, spa, play2: (g, i) => play2(g, i), chval, spaFirst: true };
export const v4rules = { play1, spa, play2: play2Rules, chval, spaFirst: true };
export const _test = { ruleMove, buildSt, winChance, potPoints, trumpChance };
