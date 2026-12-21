// Pöse – ett rum: lobby, platser, bottar och själva partiet.
// Samma kod körs på servern (ett rum per Durable Object) och i appen (spel mot bottar utan nät).
import { Game } from './engine.js';
import { BOTS } from './bots.js';

export const MINP = 3, MAXP = 6;
export const QUOTES = ['De passar i min svit!', 'Gniddass', 'Den drog maskar', '10-or slåss alltid', 'Rakt upp', 'Klöver som du behöver', 'Hjärter så de stjärter', 'Rutger så de shutger', 'Jaha, den ville du ha', 'Sån tur skulle man ha!', 'Där bytte jag upp mig!'];
// Fas där citatet får användas (null = alltid). Fas 2 räknas även när partiet är slut.
const QPHASE = [null, 1, 2, 1, 2, null, null, null, null, null, 2];
export const quoteOk = (q, phase) => QPHASE[q] == null || QPHASE[q] === (phase === 'end' ? 2 : phase);
export const DROP_MS = 15000;   // så länge väntar partiet på den som tappat anslutningen
const BOT_NAMES = ['Astrid', 'Bosse', 'Greta', 'Sixten', 'Majken', 'Ture', 'Gunnel', 'Holger', 'Doris', 'Ingrid'];
const clean = s => String(s || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 16);

export class RoomCore {
  /** env: {after(ms,fn), cancel(h), now(), rng?, send(connId, obj)} */
  constructor(code, env) {
    this.code = code; this.env = env;
    this.seats = [];             // {token, name, bot:false|'svar'|'latt', conn:null|id}
    this.host = null;            // token
    this.conns = new Map();      // connId -> token
    this.game = null;
    this.dirty = false;
    this.notice = '';
    this.dropTimers = new Map();
    this.streak = { who: null, n: 0, games: 0, name: '' };   // Pöse i rad
  }

  seatOf(token) { return this.seats.findIndex(s => s.token === token); }
  humans() { return this.seats.filter(s => !s.bot); }

  hello(cid, m) {
    const token = clean(m.token) || ('t' + cid + '-' + Math.floor(this.env.now()));
    let i = this.seatOf(token);
    if (i < 0) {
      if (this.game) return this.env.send(cid, { t: 'error', msg: 'Partiet har redan börjat i det här rummet.' });
      if (this.seats.length >= MAXP) return this.env.send(cid, { t: 'error', msg: 'Rummet är fullt (max ' + MAXP + ').' });
      this.seats.push({ token, name: clean(m.name) || 'Spelare', bot: false, conn: null });
      i = this.seats.length - 1;
    } else if (clean(m.name) && !this.game) this.seats[i].name = clean(m.name);
    const old = this.seats[i].conn;
    if (old != null && old !== cid) this.conns.delete(old);
    this.seats[i].conn = cid; this.conns.set(cid, token);
    const t = this.dropTimers.get(token); if (t) { this.env.cancel(t); this.dropTimers.delete(token); }
    if (!this.host || this.seatOf(this.host) < 0) this.host = token;
    this.touch();
  }

  close(cid) {
    const token = this.conns.get(cid); this.conns.delete(cid);
    const i = this.seatOf(token); if (i < 0) return;
    if (this.seats[i].conn === cid) this.seats[i].conn = null;
    const isOut = this.game && this.game.S.players[i] && this.game.S.players[i].out;
    if (this.game && this.game.S.phase !== 'end' && !this.seats[i].bot && !isOut) {
      // Under ett parti: kommer personen inte tillbaka snabbt avslutas partiet och hen blir Pöse.
      this.dropTimers.set(token, this.env.after(DROP_MS, () => {
        this.dropTimers.delete(token);
        const k = this.seatOf(token);
        if (k >= 0 && this.seats[k].conn == null && this.game && this.game.S.phase !== 'end' && !this.game.S.players[k].out) this.game.forfeit(k, 'tappade anslutningen');
      }));
    } else if (!this.game) {
      // I lobbyn: släpp platsen om personen inte kommer tillbaka inom en minut.
      this.dropTimers.set(token, this.env.after(60000, () => {
        this.dropTimers.delete(token);
        const k = this.seatOf(token);
        if (k >= 0 && this.seats[k].conn == null && !this.game) { this.seats.splice(k, 1); this.fixHost(); this.touch(); }
      }));
    }
    this.touch();
  }

  fixHost() {
    if (this.host && this.seatOf(this.host) >= 0) return;
    const h = this.seats.find(s => !s.bot && s.conn != null) || this.seats.find(s => !s.bot);
    this.host = h ? h.token : null;
  }

  msg(cid, m) {
    if (!m || typeof m.t !== 'string') return;
    if (m.t === 'hello') return this.hello(cid, m);
    const token = this.conns.get(cid); const i = this.seatOf(token);
    if (i < 0) return;
    const isHost = token === this.host;
    switch (m.t) {
      case 'name':
        if (!this.game && clean(m.name)) { this.seats[i].name = clean(m.name); this.touch(); }
        return;
      case 'addbot': {
        if (!isHost || this.game || this.seats.length >= MAXP) return;
        const used = new Set(this.seats.map(s => s.name));
        const name = BOT_NAMES.find(n => !used.has(n)) || 'Bott ' + (this.seats.length + 1);
        this.seats.push({ token: 'bot-' + name + '-' + Math.floor(this.env.now()) + '-' + this.seats.length, name, bot: m.level === 'latt' ? 'latt' : 'svar', conn: null });
        return this.touch();
      }
      case 'botlevel': {
        if (!isHost || this.game) return;
        const s = this.seats[m.i | 0]; if (s && s.bot) { s.bot = s.bot === 'svar' ? 'latt' : 'svar'; this.touch(); }
        return;
      }
      case 'rmseat': {
        if (!isHost || this.game) return;
        const k = m.i | 0, s = this.seats[k];
        if (!s || s.token === token) return;
        if (!s.bot && s.conn != null) return;          // kan inte kasta ut någon som är ansluten
        this.seats.splice(k, 1); this.fixHost(); return this.touch();
      }
      case 'start': {
        if (!isHost) return;
        if (this.game && this.game.S.phase !== 'end') return;
        if (this.game) { this.seats = this.seats.filter(s => s.bot || (!s.left && s.conn != null)); this.seats.forEach(s => delete s.left); this.fixHost(); }
        if (this.seats.length < MINP || this.seats.length > MAXP) { if (this.game) { this.game.destroy(); this.game = null; } return this.touch(); }
        return this.startGame();
      }
      case 'act':
        // Avvisat drag: skicka läget ändå, så att telefonen visar rätt hand igen.
        if (this.game && !this.game.act(i, m.a)) this.touch();
        return;
      case 'say': {
        // Snabbcitat: skickas till alla vid bordet. Högst ett per 1,2 sekunder och spelare.
        const q = m.q, now = this.env.now(), s = this.seats[i];
        if (!Number.isInteger(q) || q < 0 || q >= QUOTES.length || (s.saidAt != null && now - s.saidAt < 1200)) return;
        if (!quoteOk(q, this.game ? this.game.S.phase : null)) return;
        s.saidAt = now;
        for (const t of this.seats) if (!t.bot && t.conn != null) this.env.send(t.conn, { t: 'say', p: i, q });
        return;
      }
      case 'restart': {
        // Vem som helst vid bordet kan starta om; det pågående partiet avslutas för alla.
        if (!this.game) return;
        const who = this.seats[i].name;
        this.countEnd();
        this.game.destroy(); this.game = null;
        this.seats = this.seats.filter(s => s.bot || (!s.left && s.conn != null)); this.seats.forEach(s => delete s.left); this.fixHost();
        if (this.seats.length < MINP || this.seats.length > MAXP) { this.notice = who + ' startade ett nytt spel, men det behövs minst ' + MINP + ' spelare.'; return this.touch(); }
        this.startGame();
        if (this.game) this.game.log(who + ' startade ett nytt spel.');
        return this.touch();
      }
      case 'end': {
        if (!this.game) return;
        this.game.destroy(); this.game = null;
        this.notice = this.seats[i].name + ' avslutade partiet.';
        // släpp platser för de som inte längre är anslutna
        this.seats = this.seats.filter(s => s.bot || s.conn != null);
        this.fixHost();
        return this.touch();
      }
      case 'leave': {
        // Den som redan har gått ut får lämna fritt; annars blir man Pöse.
        if (this.game && this.game.S.phase !== 'end') { this.seats[i].left = true; if (!this.game.S.players[i].out) this.game.forfeit(i, 'lämnade partiet'); this.touch(); return; }
        if (this.game) { this.game.destroy(); this.game = null; }
        this.seats.splice(i, 1); this.conns.delete(cid); this.fixHost();
        this.env.send(cid, { t: 'left' });
        return this.touch();
      }
    }
  }

  startGame() {
    if (this.game) this.game.destroy();
    this.notice = '';
    const players = this.seats.map(s => ({ name: s.name, bot: s.bot }));
    // Den som sitter efter förra Pösen börjar; första partiet lottas.
    const st = this.streak, li = st.who ? this.seats.findIndex(s => (s.bot ? 'bot:' + s.name : s.token) === st.who) : -1;
    this.game = new Game(players, {
      leader: li >= 0 ? (li + 1) % this.seats.length : undefined,
      after: this.env.after, cancel: this.env.cancel, now: this.env.now, rng: this.env.rng,
      bots: BOTS, onChange: () => this.touch(),
    });
    this.touch();
  }

  touch() {
    if (this.dirty) return;
    this.dirty = true;
    this.env.after(0, () => { this.dirty = false; this.broadcast(); });
  }

  countEnd() {
    // Räknar hur många partier i rad samma spelare har blivit Pöse.
    const g = this.game;
    if (!g || g.S.phase !== 'end' || g.counted) return;
    g.counted = true;
    const l = g.S.loser, s = this.seats[l], st = this.streak;
    st.games++;
    if (l < 0 || !s) { st.who = null; st.n = 0; return; }
    const who = s.bot ? 'bot:' + s.name : s.token;
    st.n = st.who === who ? st.n + 1 : 1; st.who = who; st.name = s.name;
  }

  roomView(i) {
    this.countEnd();
    const st = this.streak;
    return {
      streak: { n: st.n, name: st.name, game: st.games, you: !!this.seats[i] && st.who === this.seats[i].token },
      code: this.code, you: i, host: this.seats[i] && this.seats[i].token === this.host,
      status: this.game ? 'game' : 'lobby', notice: this.notice, min: MINP, max: MAXP, dropSec: DROP_MS / 1000,
      seats: this.seats.map(s => ({ name: s.name, bot: s.bot, online: !!s.bot || s.conn != null, host: s.token === this.host })),
    };
  }

  broadcast() {
    this.seats.forEach((s, i) => {
      if (s.bot || s.conn == null) return;
      this.env.send(s.conn, { t: 'state', room: this.roomView(i), game: this.game ? this.game.view(i) : null });
    });
    if (this.game) this.game.flushEvents();
  }

  destroy() { if (this.game) this.game.destroy(); for (const t of this.dropTimers.values()) this.env.cancel(t); }
}
