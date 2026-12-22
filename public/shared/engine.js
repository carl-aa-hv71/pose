// Pöse – spelmotor. Ren JavaScript utan DOM, används av servern, appen och testerna.
// Alla regler bor här. Tid och slump kommer utifrån (sched/now/rng), så att samma kod
// kan köras i realtid på servern och i snabbspolad simulering i testerna.

export const SU = ['s', 'h', 'c', 'd'];
export const SYM = { s: '♠', h: '♥', d: '♦', c: '♣' };
export const SN = { s: 'spader', h: 'hjärter', d: 'ruter', c: 'klöver' };
export const RN = r => ({ 11: 'Kn', 12: 'D', 13: 'K', 14: 'E' })[r] || String(r);
export const K = c => c.s + c.r;
export const ct = c => SYM[c.s] + RN(c.r);
export const DRAW_MS = 2000;      // människor: tid att dra innan det sker automatiskt
export const BOT_MIN_MS = 2000;   // bottar: minsta tid per drag

const sameCard = (a, b) => a.s === b.s && a.r === b.r;

export class Game {
  /**
   * players: [{name, bot:false|'v1'|'v2'}]
   * env: {after(ms, fn) -> handle, cancel(handle), now() -> ms, rng() -> [0,1), onChange(), bots:{v1,v2}}
   */
  constructor(players, env) {
    this.env = env;
    this.rng = env.rng || Math.random;
    this.timers = new Set();
    this.botPlan = {};      // seat -> tk som redan är schemalagd
    this.botBusy = {};      // seat -> true medan en bott har ett spä/drag på väg
    this.pendDraw = {};
    this.potT = 0;
    this.events = [];       // korta händelser för klientens animationer (töms efter varje utskick)
    const n = players.length;
    const deck = [];
    for (const s of SU) for (let r = 2; r <= 14; r++) deck.push({ s, r });
    this.shuffle(deck);
    this.S = {
      n, phase: 1,
      players: players.map(p => ({ name: p.name, bot: p.bot || false, hand: [], won: [], trump: null, out: false })),
      pile: deck, pot: [], plays: [], order: [], oi: 0, turn: -1, tk: 0, stage: 'play',
      fight: false, fighters: [], leader: Number.isInteger(env.leader) && env.leader >= 0 && env.leader < n ? env.leader : Math.floor(this.rng() * n), winner: -1, split: null, sd: null,
      trumpOwner: -1, trumpCard: null, trumpSuit: null, rev: null,
      table: [], cnt: n, turning: false, flipped: false, nextLead: -1,
      outs: [], loser: -1, log: [], gone: 0, goneCards: [], last: null, stall: 0, picked: {}, dl: {}, seq: 0, chq: null, known: Array.from({ length: n }, () => []),
    };
    for (let k = 0; k < 3; k++) for (let i = 0; i < n; i++) this.S.players[i].hand.push(this.S.pile.pop());
    this.log(this.nm(this.S.leader) + ' börjar.');
    this.startRound();
  }

  // ---------- hjälp ----------
  shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  rnd(a, b) { return a + this.rng() * (b - a); }
  P(i) { return this.S.players[i]; }
  nm(i) { return this.S.players[i].name; }
  isBot(i) { return !!this.S.players[i].bot; }
  seats(s) { const n = this.S.n; return Array.from({ length: n }, (_, k) => (s + k) % n); }
  log(t) { const L = this.S.log; L.push(t); if (L.length > 60) L.shift(); }
  ev(e) { this.events.push(e); }
  after(ms, fn) {
    const h = this.env.after(ms, () => { this.timers.delete(h); if (!this.dead) fn(); });
    this.timers.add(h); return h;
  }
  destroy() { this.dead = true; for (const h of this.timers) this.env.cancel(h); this.timers.clear(); }
  changed() {
    this.S.seq++;
    this.botTick();
    if (this.env.onChange) this.env.onChange();
  }
  // Offentligt minne: kort som alla har sett hamna hos spelare j (pottar, skit, plockade kort, trumfkortet).
  // Kort som låg kvar på hand när fas 1 tog slut hamnar aldrig här. Bottar får läsa detta, inte andras händer.
  know(j, c) { const k = K(c); if (!this.S.known[j].includes(k)) this.S.known[j].push(k); }
  forget(c) { const k = K(c); for (const a of this.S.known) { const x = a.indexOf(k); if (x >= 0) a.splice(x, 1); } }
  take(i, c) { const h = this.P(i).hand, k = h.findIndex(x => sameCard(x, c)); if (k >= 0) h.splice(k, 1); return k >= 0; }
  findInHand(i, key) { return this.P(i).hand.find(x => K(x) === key); }

  // ==================== FAS 1 ====================
  canSpa(c) { return this.S.phase === 1 && this.S.pot.length > 0 && this.S.pot.some(x => x.c.r === c.r); }

  startRound() {
    const S = this.S;
    S.stage = 'play'; S.fight = false; S.plays = []; S.fighters = []; S.winner = -1; S.split = null;
    S.order = this.seats(S.leader).filter(i => this.P(i).hand.length || S.pile.length); S.oi = 0; S.tk++;
    if (!S.order.length) return this.endPhase1();
    S.turn = S.order[0];
    this.changed();
  }

  advance() {
    const S = this.S;
    S.oi++;
    while (S.oi < S.order.length && !this.P(S.order[S.oi]).hand.length && !S.pile.length) S.oi++;
    S.tk++;
    if (S.oi >= S.order.length) {
      S.turn = -1; S.stage = 'judge'; this.changed();
      this.after(650, () => this.judge());
    } else { S.turn = S.order[S.oi]; this.changed(); }
  }

  draw(i) {
    const S = this.S;
    if (!S.pile.length) return false;
    const c = S.pile.pop();
    if (!S.pile.length) {
      this.P(i).trump = c; S.trumpOwner = i;
      this.log(this.nm(i) + ' tog sista kortet: trumfkortet!');
      this.ev({ t: 'trump', p: i });
    } else this.P(i).hand.push(c);
    return true;
  }

  refill(i) {
    const S = this.S;
    if (S.phase !== 1 || !S.pile.length || this.P(i).hand.length >= 3) { delete S.dl[i]; return; }
    if (!this.isBot(i)) {
      if (S.dl[i]) return;
      S.dl[i] = this.env.now() + DRAW_MS;
      const due = S.dl[i];
      this.after(DRAW_MS, () => {
        if (S.dl[i] !== due) return;
        delete S.dl[i];
        let n = 0;
        while (S.phase === 1 && S.pile.length && this.P(i).hand.length < 3) { this.draw(i); n++; }
        if (n) { this.log(this.nm(i) + ' drog ' + n + ' kort automatiskt.'); this.changed(); this.botSpa(); }
      });
      return;
    }
    if (this.pendDraw[i]) return;
    this.pendDraw[i] = true;
    this.after(S.pile.length <= 3 ? this.rnd(250, 700) : this.rnd(450, 1100), () => {
      this.pendDraw[i] = false;
      if (S.phase !== 1 || !S.pile.length || this.P(i).hand.length >= 3) return;
      this.draw(i); this.changed(); this.refill(i); this.botSpa();
    });
  }

  play1(i, c) {
    const S = this.S;
    if (!this.take(i, c)) return false;
    S.pot.push({ c, p: i, k: S.fight ? 'f' : 'p' }); S.plays.push({ c, p: i }); this.potT = this.env.now();
    this.log(this.nm(i) + ' lägger ' + ct(c));
    this.refill(i);
    this.advance();
    this.botSpa();
    return true;
  }

  chansa(i) {
    const S = this.S;
    if (S.phase !== 1 || S.stage !== 'play' || S.turn !== i || S.pile.length < 2 || S.chq) return false;
    const c = S.pile.pop();
    if (this.canSpa(c)) {
      // Kortet finns redan i potten: spelaren väljer att lägga eller spä det.
      S.chq = { p: i, c };
      this.log(this.nm(i) + ' chansar och drar ' + ct(c) + ', som går att spä');
      if (this.isBot(i)) {
        const b = this.brain(i), top = Math.max(-1, ...S.plays.map(x => x.c.r)), key = S.tk;
        const v = b.chval ? (b.chval(this, i, c) === 'spa' ? 'spa' : 'lagg') : c.r > top ? 'lagg' : 'spa';
        this.after(this.rnd(900, 1500), () => { if (S.chq && S.chq.p === i && S.tk === key) this.chval(i, v); });
      }
      this.changed();
      return true;
    }
    return this.placeChansa(i, c);
  }

  chval(i, v) {
    const S = this.S;
    if (S.phase !== 1 || !S.chq || S.chq.p !== i || (v !== 'lagg' && v !== 'spa')) return false;
    const c = S.chq.c; S.chq = null;
    if (v === 'lagg') return this.placeChansa(i, c);
    S.pot.push({ c, p: i, k: 's', ch: 1 }); this.potT = this.env.now();
    this.log(this.nm(i) + ' spär det chansade kortet ' + ct(c));
    this.ev({ t: 'spa', p: i, r: c.r });
    S.tk++;
    this.changed();
    this.botSpa();
    return true;
  }

  placeChansa(i, c) {
    const S = this.S;
    S.pot.push({ c, p: i, k: S.fight ? 'f' : 'p', ch: 1 }); S.plays.push({ c, p: i }); this.potT = this.env.now();
    this.log(this.nm(i) + ' chansar: ' + ct(c));
    this.advance();
    this.botSpa();
    return true;
  }

  spa(i, c) {
    const S = this.S;
    if (!this.canSpa(c) || !this.take(i, c)) return false;
    S.pot.push({ c, p: i, k: 's' }); this.potT = this.env.now();
    this.log(this.nm(i) + ' spär ' + ct(c));
    this.ev({ t: 'spa', p: i, r: c.r });
    this.refill(i);
    if (S.stage === 'play' && S.turn === i && !this.P(i).hand.length && !S.pile.length) this.advance();
    else this.changed();
    this.botSpa();
    return true;
  }

  judge() {
    const S = this.S;
    if (S.phase !== 1 || S.stage !== 'judge') return;
    const pl = S.plays;
    if (!pl.length) return this.win(S.fighters[0] ?? S.leader);
    const n = {}; pl.forEach(x => n[x.c.r] = (n[x.c.r] || 0) + 1);
    const tied = Object.keys(n).filter(r => n[r] > 1).map(Number);
    if (tied.length) {
      const r = Math.max(...tied), f = pl.filter(x => x.c.r === r).map(x => x.p);
      const can = f.filter(i => this.P(i).hand.length || S.pile.length);
      this.log('Slåss! ' + f.map(i => this.nm(i)).join(' mot '));
      if (!can.length) {
        S.stage = 'won'; S.winner = -1; S.split = f; S.turn = -1; S.tk++; this.changed();
        this.after(1600, () => this.collect());
        return;
      }
      S.fight = true; S.fighters = f; S.plays = []; S.order = can; S.oi = 0; S.turn = can[0]; S.stage = 'play'; S.tk++;
      this.changed();
      return;
    }
    this.win(pl.reduce((a, b) => b.c.r > a.c.r ? b : a).p);
  }

  win(w) {
    const S = this.S;
    S.stage = 'won'; S.winner = w; S.turn = -1; S.tk++; this.potT = this.env.now();
    this.log(this.nm(w) + ' vinner potten.');
    this.changed();
    if (this.isBot(w)) this.botWait(w, this.env.now());
    this.botSpa();
  }

  botWait(w, t0) {
    const S = this.S;
    this.after(400, () => {
      if (S.phase !== 1 || S.stage !== 'won' || S.winner !== w) return;
      const now = this.env.now();
      if ((now - this.potT > 1800 && !this.botBusy[w]) || now - t0 > 12000) { this.log(this.nm(w) + ' vänder.'); this.collect(); }
      else this.botWait(w, t0);
    });
  }

  vand(i) {
    const S = this.S;
    if (S.phase !== 1 || S.stage !== 'won' || S.winner !== i || S.split) return false;
    this.collect(); return true;
  }

  collect() {
    const S = this.S;
    if (S.phase !== 1 || S.stage !== 'won') return;
    const w = S.winner, n = S.pot.length;
    if (S.split) {
      // Lika och inga kort kvar: potten blandas och delas ut öppet, vartannat kort, som skiten.
      const f = S.split;
      S.sd = { to: f.slice(), queue: this.shuffle(S.pot.map(x => x.c)), dealt: {}, k: 0, done: false };
      f.forEach(i => S.sd.dealt[i] = []);
      S.pot = []; S.stage = 'split'; S.tk++;
      this.log('Potten delas mellan ' + f.map(i => this.nm(i)).join(' och ') + '.');
      this.changed();
      this.after(1400, () => this.splitNext());
      return;
    } else {
      this.P(w).won.push(...S.pot.map(x => x.c)); S.pot.forEach(x => this.know(w, x.c)); S.pot = [];
      this.ev({ t: 'collect', to: [w] });
      this.log(this.nm(w) + ' tar ' + n + ' kort.'); S.leader = w;
    }
    if (!S.pile.length && S.players.some(p => p.hand.length <= 1)) return this.endPhase1();
    this.startRound();
  }

  splitNext() {
    const S = this.S, D = S.sd;
    if (!D || S.phase !== 1) return;
    if (D.k < D.queue.length) {
      const c = D.queue[D.k], i = D.to[D.k % D.to.length]; D.k++;
      D.dealt[i].push(c); this.changed();
      this.after(800, () => this.splitNext());
      return;
    }
    D.done = true; this.changed();
    this.after(2200, () => {
      D.to.forEach(i => { this.P(i).won.push(...D.dealt[i]); D.dealt[i].forEach(c => this.know(i, c)); this.log(this.nm(i) + ' får ' + D.dealt[i].map(ct).join(' ')); });
      S.leader = D.to[0]; S.split = null; S.sd = null; S.stage = 'won';
      if (!S.pile.length && S.players.some(p => p.hand.length <= 1)) return this.endPhase1();
      this.startRound();
    });
  }

  // ==================== GRÄNSEN OCH SKITEN ====================
  endPhase1() {
    const S = this.S;
    S.players.forEach(p => { p.won.push(...p.hand); p.hand = []; });
    S.dl = {};
    const o = S.trumpOwner, tc = this.P(o).trump;
    this.P(o).won.push(tc); this.P(o).trump = null; this.know(o, tc);
    S.phase = 'rev'; S.turn = -1; S.trumpCard = tc; S.trumpSuit = tc.s; S.tk++;
    const counts = S.players.map(p => p.won.length);
    const fails = this.seats((o + 1) % S.n).filter(i => counts[i] < tc.r);
    S.rev = { lim: tc.r, counts, fails, one: fails.length === 1, dealt: {}, dealing: false, done: !fails.length };
    this.log('Fas 1 klar. Trumfkortet är ' + ct(tc) + ', gränsen ' + tc.r + ' kort.');
    this.changed();
    this.after(fails.length ? 4200 : 4500, () => fails.length ? this.dealSkit() : this.startPhase2());
  }

  dealSkit() {
    const S = this.S, R = S.rev;
    if (S.phase !== 'rev' || R.dealing) return;
    const T = S.trumpSuit, sk = [];
    // En spelare under gränsen: bara femmorna och trumf 2–6 delas ut; övriga 2–4:or går till vändhögen.
    const isSkit = R.one ? c => c.r === 5 || (c.s === T && c.r <= 6) : c => c.r <= 5 || (c.s === T && c.r === 6);
    const isOut = R.one ? c => c.r <= 4 && c.s !== T : () => false;
    let nOut = 0;
    S.players.forEach(p => { p.won = p.won.filter(c => isSkit(c) ? (sk.push(c), false) : isOut(c) ? (S.goneCards.push(c), nOut++, false) : true); });
    sk.forEach(c => this.forget(c)); S.goneCards.forEach(c => this.forget(c));
    if (nOut) { S.gone += nOut; R.outN = nOut; this.log(nOut + ' kort (2–4:or utom trumf) läggs i vändhögen.'); }
    R.queue = this.shuffle(sk); R.k = 0; R.dealing = true; R.fails.forEach(i => R.dealt[i] = []);
    this.log('Skiten delas ut.');
    this.dealNext();
  }

  dealNext() {
    const S = this.S, R = S.rev;
    if (S.phase !== 'rev') return;
    if (!R.queue.length) { R.done = true; this.changed(); this.after(2800, () => this.startPhase2()); return; }
    const i = R.fails[R.k++ % R.fails.length], c = R.queue.shift();
    R.dealt[i].push(c); this.P(i).won.push(c); this.know(i, c);
    this.changed();
    this.after(R.one ? 230 : 920, () => this.dealNext());
  }

  // ==================== FAS 2 ====================
  ord(c) { return (c.s === this.S.trumpSuit ? 4 : SU.indexOf(c.s)) * 20 + c.r; }
  sortH(h) {
    // Trumf ligger alltid sist (längst till höger). Övriga färger ordnas så att två röda
    // eller två svarta inte hamnar bredvid varandra, när det går.
    const T = this.S.trumpSuit, red = s => s === 'h' || s === 'd';
    const rest = SU.filter(s => s !== T && h.some(c => c.s === s)), tail = h.some(c => c.s === T) ? [T] : [];
    const perms = a => a.length <= 1 ? [a] : a.flatMap((x, k) => perms([...a.slice(0, k), ...a.slice(k + 1)]).map(p => [x, ...p]));
    let best = [...rest, ...tail], bc = 1e9;
    for (const p of perms(rest)) { const q = [...p, ...tail]; let c = 0; for (let k = 1; k < q.length; k++) if (red(q[k]) === red(q[k - 1])) c++; if (c < bc) { bc = c; best = q; } }
    const pos = {}; best.forEach((s, k) => pos[s] = k);
    return h.sort((a, b) => (pos[a.s] - pos[b.s]) * 20 + a.r - b.r);
  }

  alive() { return this.S.players.map((p, i) => i).filter(i => !this.P(i).out); }
  nextA(i) { const n = this.S.n; for (let k = 1; k <= n; k++) { const j = (i + k) % n; if (!this.P(j).out) return j; } return -1; }
  top() { const t = this.S.table, p = t[t.length - 1]; return p ? p.cards[p.cards.length - 1] : null; }
  beats(c, t) { return !t || (c.s === t.s ? c.r > t.r : c.s === this.S.trumpSuit); }
  ladder(cs) { return cs.every((c, k) => !k || (c.s === cs[0].s && c.r === cs[k - 1].r + 1)); }
  groups() {
    const t = this.S.table, g = [];
    t.forEach((pl, k) => {
      const a = k && t[k - 1].cards[t[k - 1].cards.length - 1], b = pl.cards[0];
      if (k && a.s === b.s && b.r === a.r + 1) g[g.length - 1]++; else g.push(1);
    });
    return g;
  }
  pickCards() { return this.S.table.slice(0, this.groups()[0] || 0).flatMap(x => x.cards); }
  validMove(i, cs) {
    if (!cs.length || cs.some(c => !this.P(i).hand.some(x => sameCard(x, c)))) return false;
    const s = [...cs].sort((a, b) => a.r - b.r);
    return this.ladder(s) && this.beats(s[0], this.top());
  }
  moves(i) {
    const h = this.P(i).hand, t = this.top(), ms = [];
    for (const c of h) {
      if (!this.beats(c, t)) continue;
      let seq = [c]; ms.push(seq);
      for (;;) { const l = seq[seq.length - 1], nx = h.find(x => x.s === l.s && x.r === l.r + 1); if (!nx) break; seq = [...seq, nx]; ms.push(seq); }
    }
    return ms;
  }
  out(i) { this.S.stall = 0; this.P(i).out = true; this.S.outs.push(i); this.log(this.nm(i) + ' gick ut!'); this.ev({ t: 'out', p: i }); }

  startPhase2() {
    const S = this.S;
    if (S.phase !== 'rev') return;
    S.phase = 2; S.table = []; S.rev.queue = null;
    S.players.forEach((p, i) => { p.hand = this.sortH(p.won); p.won = []; if (!p.hand.length) this.out(i); });
    if (this.alive().length <= 1) return this.endGame();
    S.cnt = this.alive().length;
    S.turn = this.P(S.trumpOwner).out ? this.nextA(S.trumpOwner) : S.trumpOwner; S.tk++;
    this.log('Fas 2! ' + this.nm(S.turn) + ' börjar på öppen gata.');
    this.changed();
  }

  play2(i, cs) {
    const S = this.S;
    cs = [...cs].sort((a, b) => a.r - b.r);
    cs.forEach(c => { this.take(i, c); this.forget(c); });
    S.table.push({ p: i, cards: cs });
    this.log(this.nm(i) + ' lägger ' + cs.map(ct).join(' '));
    S.last = { p: i, t: 'lade', cards: cs.slice() };
    if (!this.P(i).hand.length) this.out(i);
    S.tk++;
    if (this.alive().length <= 1) return this.endGame();
    if (S.table.length >= S.cnt) { this.log('Bordet vänds.'); return this.turnTable(this.P(i).out ? this.nextA(i) : i); }
    S.turn = this.nextA(i);
    this.changed();
  }

  pick2(i) {
    const S = this.S;
    const n = this.groups()[0]; if (!n) return false;
    const cs = S.table.splice(0, n).flatMap(x => x.cards);
    this.P(i).hand.push(...cs); this.sortH(this.P(i).hand); cs.forEach(c => this.know(i, c));
    S.picked[i] = cs.map(K); S.stall++;
    this.log(this.nm(i) + ' plockar ' + cs.map(ct).join(' '));
    S.last = { p: i, t: 'plockade', cards: cs.slice() };
    this.ev({ t: 'pick', p: i, n: cs.length });
    S.cnt = this.alive().length; S.tk++;
    if (S.table.length && S.table.length >= S.cnt) { this.log('Bordet vänds.'); return this.turnTable(this.nextA(i)); }
    S.turn = this.nextA(i);
    this.changed();
    return true;
  }

  turnTable(lead) {
    const S = this.S;
    S.turning = true; S.flipped = false; S.nextLead = lead; S.turn = -1; S.tk++;
    this.changed();
    this.after(1500, () => {
      if (!S.turning) return;
      S.flipped = true; this.changed();
      this.after(650, () => this.finishTurn());
    });
  }

  finishTurn() {
    const S = this.S;
    if (!S.turning) return;
    S.gone += S.table.reduce((a, pl) => a + pl.cards.length, 0);
    for (const pl of S.table) S.goneCards.push(...pl.cards);
    this.ev({ t: 'gone' });
    S.table = []; S.turning = false; S.flipped = false; S.stall = 0; S.cnt = this.alive().length; S.turn = S.nextLead; S.tk++;
    this.log(this.nm(S.turn) + ' spelar ut på öppen gata.');
    this.changed();
  }

  // Någon tappade anslutningen eller lämnade: partiet slutar och den personen blir Pöse.
  forfeit(i, why) {
    const S = this.S;
    if (S.phase === 'end') return;
    for (const h of this.timers) this.env.cancel(h);
    this.timers.clear();
    S.phase = 'end'; S.loser = i; S.forfeit = i; S.turn = -1; S.turning = false; S.dl = {};
    this.log(this.nm(i) + ' ' + why + ' och blir Pöse!');
    this.changed();
  }

  endGame() {
    const S = this.S;
    const a = this.alive(); S.loser = a[0] ?? -1; S.phase = 'end'; S.turn = -1; S.turning = false;
    if (S.loser >= 0) this.log(this.nm(S.loser) + ' är Pöse!');
    this.changed();
  }

  // ==================== DRAG FRÅN SPELARE ====================
  act(i, a) {
    const S = this.S;
    if (this.dead || !a || typeof a.t !== 'string') return false;
    const card = typeof a.k === 'string' ? this.findInHand(i, a.k) : null;
    switch (a.t) {
      case 'play': return S.phase === 1 && S.stage === 'play' && S.turn === i && !S.chq && !!card && this.play1(i, card);
      case 'spa': return !!card && !(S.chq && S.chq.p === i) && this.spa(i, card);
      case 'chval': return this.chval(i, a.v);
      case 'chansa': return this.chansa(i);
      case 'draw': {
        if (S.phase !== 1 || !S.pile.length || this.P(i).hand.length >= 3) return false;
        this.draw(i);
        if (this.P(i).hand.length >= 3 || !S.pile.length) delete S.dl[i];
        this.changed(); this.botSpa(); return true;
      }
      case 'vand': return this.vand(i);
      case 'lagg': {
        if (S.phase !== 2 || S.turning || S.turn !== i || !Array.isArray(a.ks)) return false;
        const cs = a.ks.map(k => this.findInHand(i, k)).filter(Boolean);
        if (cs.length !== a.ks.length || !this.validMove(i, cs)) return false;
        this.play2(i, cs); return true;
      }
      case 'plocka': return S.phase === 2 && !S.turning && S.turn === i && S.table.length > 0 && this.pick2(i);
    }
    return false;
  }

  // ==================== BOTTAR ====================
  brain(i) { const b = this.env.bots || {}; return b[this.P(i).bot] || b.v2 || b.v1; }

  botTick() {
    const S = this.S;
    if (this.dead) return;
    const i = S.turn;
    if (i < 0 || !this.isBot(i) || this.botPlan[i] === S.tk) return;
    if (S.phase === 1 && S.stage === 'play') {
      this.botPlan[i] = S.tk; const key = S.tk;
      this.after(this.rnd(BOT_MIN_MS, BOT_MIN_MS + 900), () => {
        if (S.phase !== 1 || S.stage !== 'play' || S.tk !== key || S.turn !== i || S.chq) return;
        if (!this.P(i).hand.length && !S.pile.length) return this.advance();
        const b = this.brain(i);
        if (b.spaFirst && !this.botBusy[i]) {
          // Spä först, dra, och lägg sedan (till exempel för att komma åt trumfkortet).
          const s = b.spa(this, i);
          if (s && s.card && this.canSpa(s.card) && this.spa(i, s.card)) {
            this.after(this.rnd(1000, 1400), () => {
              if (S.phase !== 1 || S.stage !== 'play' || S.tk !== key || S.turn !== i || S.chq) return;
              this.botPlay1(i);
            });
            return;
          }
        }
        this.botPlay1(i);
      });
    } else if (S.phase === 2 && !S.turning) {
      this.botPlan[i] = S.tk; const key = S.tk;
      this.after(this.rnd(BOT_MIN_MS, BOT_MIN_MS + 900), () => {
        if (S.phase !== 2 || S.turning || S.tk !== key || S.turn !== i) return;
        const d = this.brain(i).play2(this, i);
        if (d && d.cards && this.validMove(i, d.cards)) return this.play2(i, d.cards);
        if (S.table.length && this.pick2(i)) return;
        const ms = this.moves(i); if (ms.length) this.play2(i, ms[0]);
      });
    }
  }

  botPlay1(i) {
    const S = this.S;
    if (!this.P(i).hand.length && !S.pile.length) return this.advance();
    const d = this.brain(i).play1(this, i);
    if (d && d.chansa && this.chansa(i)) return;
    if (d && d.card && this.P(i).hand.some(x => sameCard(x, d.card)) && this.play1(i, d.card)) return;
    const h = this.P(i).hand;
    if (h.length) this.play1(i, h[0]); else if (!this.chansa(i)) this.advance();
  }

  botSpa() {
    const S = this.S;
    if (this.dead || S.phase !== 1 || !S.pot.length || !S.pile.length) return;
    for (let i = 0; i < S.n; i++) {
      if (!this.isBot(i) || this.botBusy[i]) continue;
      const d = this.brain(i).spa(this, i);
      if (!d) continue;
      this.botBusy[i] = true;
      const c = d.card;
      this.after(d.fast ? this.rnd(950, 1100) : d.mine ? this.rnd(2000, 2600) : this.rnd(2000, 3500), () => {
        this.botBusy[i] = false;
        if (S.phase === 1 && S.pile.length && this.P(i).hand.some(x => sameCard(x, c)) && this.canSpa(c)) this.spa(i, c);
      });
    }
  }

  // ==================== VY PER SPELARE ====================
  view(i) {
    const S = this.S, now = this.env.now();
    const v = {
      you: i, n: S.n, phase: S.phase, seq: S.seq,
      names: S.players.map(p => p.name), bots: S.players.map(p => !!p.bot),
      hands: S.players.map(p => p.hand.length), won: S.players.map(p => p.won.length),
      trumpSeat: S.players.findIndex(p => !!p.trump),
      out: S.players.map(p => p.out),
      hand: this.P(i).hand.slice(),
      chq: S.chq ? { p: S.chq.p, c: S.chq.c } : null,
      pile: S.pile.length, pot: S.pot.map(x => ({ c: x.c, p: x.p, k: x.k, ch: x.ch || 0 })),
      plays: S.plays.map(x => ({ c: x.c, p: x.p })),
      stage: S.stage, turn: S.turn, fight: S.fight, fighters: S.fighters.slice(), winner: S.winner, split: S.split, sd: S.sd ? { to: S.sd.to.slice(), dealt: S.sd.dealt, done: S.sd.done, total: S.sd.queue.length } : null,
      trumpOwner: S.trumpOwner, trumpSuit: S.phase === 1 ? null : S.trumpSuit, trumpCard: S.phase === 1 ? null : S.trumpCard,
      rev: S.rev ? { lim: S.rev.lim, counts: S.rev.counts, fails: S.rev.fails, dealt: S.rev.dealt, dealing: S.rev.dealing, done: S.rev.done } : null,
      table: S.table, cnt: S.cnt, turning: S.turning, flipped: S.flipped, groups: S.phase === 2 ? this.groups() : [],
      outs: S.outs.slice(), loser: S.loser, forfeit: S.forfeit ?? -1, gone: S.gone, last: S.last,
      log: S.log.slice(-40), dl: S.dl[i] ? Math.max(0, S.dl[i] - now) : 0,
      events: this.events.slice(),
    };
    return v;
  }
  flushEvents() { this.events = []; }
}
