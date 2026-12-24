// Pöse – appen: startsida, lobby och bordet. Pratar med servern via WebSocket,
// eller med ett lokalt rum (spel mot bottar utan internet).
import { SYM, SN, RN, K, ct } from './shared/engine.js';
import { RoomCore, QUOTES, quoteOk } from './shared/roomcore.js';

const $ = id => document.getElementById(id);
const esc = t => String(t).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const red = c => c.s === 'h' || c.s === 'd';
const COL = ['#8fd3ff', '#ffa07a', '#c9a7ff', '#9be89b', '#ff8fb1', '#7fd6c8', '#b0c4ff', '#ff7f7f', '#e3a8ff', '#86e3e3'];
const RM = matchMedia('(prefers-reduced-motion: reduce)');
const store = { get(k) { try { return localStorage.getItem(k); } catch (_) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (_) {} } };

let TOKEN = store.get('pose-token');
if (!TOKEN) { TOKEN = 'u' + Math.random().toString(36).slice(2) + Date.now().toString(36); store.set('pose-token', TOKEN); }
let NAME = store.get('pose-name') || '';

// ---------------------------------------------------------------- kort
const FACE = {};
function pipXY(r) {
  const A = [], p = (x, y) => A.push([x, y]), col = ys => ys.forEach(y => { p(37, y); p(63, y); });
  const L4 = [25, 55.7, 86.3, 117];
  if (r === 2) { p(50, 25); p(50, 117); }
  else if (r === 3) { p(50, 25); p(50, 71); p(50, 117); }
  else if (r === 4) col([25, 117]);
  else if (r === 5) { col([25, 117]); p(50, 71); }
  else if (r === 6) col([25, 71, 117]);
  else if (r === 7) { col([25, 71, 117]); p(50, 48); }
  else if (r === 8) { col([25, 71, 117]); p(50, 48); p(50, 94); }
  else if (r === 9) { col(L4); p(50, 71); }
  else if (r === 10) { col(L4); p(50, 40); p(50, 102); }
  return A;
}
function face(c) {
  const k = c.s + c.r; if (FACE[k]) return FACE[k];
  const S = '#s-' + c.s, u = (x, y, s, rot) => `<use href="${S}" x="${(x - s / 2).toFixed(1)}" y="${(y - s / 2).toFixed(1)}" width="${s}" height="${s}"${rot ? ` transform="rotate(180 ${x} ${y})"` : ''}/>`;
  const rn = RN(c.r), two = rn.length > 1;
  const ix = `<text x="13" y="${two ? 23 : 25}" text-anchor="middle" font-size="${two ? 22 : 26}" font-weight="700" letter-spacing="${two ? -1.8 : 0}" fill="currentColor">${rn}</text>${u(13, 36, 13)}`;
  let body = '';
  if (c.r === 14) body = u(50, 71, c.s === 's' ? 48 : 40);
  else if (c.r > 10) {
    const id = { 11: 'h-J', 12: 'h-D', 13: 'h-K' }[c.r];
    body = `<rect x="6" y="6" width="88" height="130" rx="3" fill="none" stroke="#7d93b8" stroke-width="1"/><use href="#${id}" x="6" y="6" width="88" height="65"/><use href="#${id}" x="6" y="6" width="88" height="65" transform="rotate(180 50 71)"/>`;
  } else { const s = c.r >= 9 ? 15 : 17; body = pipXY(c.r).map(([x, y]) => u(x, y, s, y > 72)).join(''); }
  return FACE[k] = `<svg viewBox="0 0 100 142" aria-hidden="true">${body}${ix}<g transform="rotate(180 50 71)">${ix}</g></svg>`;
}
const cardH = (c, cls, k, pk) => `<div class="card${red(c) ? ' red' : ''}${cls ? ' ' + cls : ''}"${pk ? ` data-pk="${K(c)}"` : ''}${k ? ` data-k="${K(c)}" role="button" tabindex="0" aria-label="${SN[c.s]} ${RN(c.r)}"` : ''}>${face(c)}</div>`;

// ---------------------------------------------------------------- anslutning
let conn = null, ROOM = null, V = null, PV = null, gotAt = 0;

class Remote {
  constructor(code) { this.code = code; this.closed = false; this.retry = 0; this.open(); this.ping = setInterval(() => this.send({ t: 'ping' }), 25000); }
  open() {
    const ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws/' + this.code);
    this.ws = ws;
    ws.onopen = () => { this.retry = 0; net(true); ws.send(JSON.stringify({ t: 'hello', token: TOKEN, name: NAME })); };
    ws.onmessage = e => { let m; try { m = JSON.parse(e.data); } catch (_) { return; } if (m.t !== 'pong') onMsg(m); };
    ws.onclose = () => {
      if (this.closed) return;
      net(false);
      const d = Math.min(8000, 400 * 2 ** this.retry++);
      this.timer = setTimeout(() => { if (!this.closed) this.open(); }, d);
    };
  }
  wake() { if (!this.closed && this.ws && this.ws.readyState > 1) { clearTimeout(this.timer); this.open(); } }
  send(m) { if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(m)); }
  close() { this.closed = true; clearInterval(this.ping); clearTimeout(this.timer); try { this.ws.close(); } catch (_) {} net(true); }
}

class Local {
  constructor() {
    this.code = 'LOKAL';
    this.core = new RoomCore('LOKAL', { after: (ms, f) => setTimeout(f, ms), cancel: h => clearTimeout(h), now: () => Date.now(), send: (cid, o) => setTimeout(() => onMsg(o), 0) });
    this.core.msg(1, { t: 'hello', token: TOKEN, name: NAME || 'Du' });
    for (let k = 0; k < 3; k++) this.core.msg(1, { t: 'addbot', level: 'svar' });
  }
  send(m) { this.core.msg(1, m); }
  wake() {}
  close() { this.core.destroy(); }
}

document.addEventListener('visibilitychange', () => { if (!document.hidden && conn) conn.wake(); });
function net(ok) { $('net').hidden = ok; }
let lastStreak = null;
// pratbubbla vid spelaren som sa något
function bubble(p, text) {
  const el = document.createElement('div'); el.className = 'bub';
  let x, y;
  if (p === me()) { const r = $('me').getBoundingClientRect(); x = r.left + r.width / 2; y = r.top - 6; el.innerHTML = '<small>Du</small>' + esc(text); }
  else {
    const a = $('av-' + p); if (!a) return;
    const r = a.getBoundingClientRect(); x = r.left + r.width / 2; y = r.top - 6;
    if (y < 90) { y = r.bottom + 34; el.classList.add('below'); }
    el.innerHTML = `<small>${esc(V.names[p] || '')}</small>` + esc(text);
  }
  x = Math.max(110, Math.min(innerWidth - 110, x));
  el.style.left = x + 'px'; el.style.top = y + 'px';
  document.body.appendChild(el); setTimeout(() => el.remove(), 3300);
}
function sayMenu(open) {
  const m = $('saymenu'); m.hidden = !open; $('saybtn').classList.toggle('open', open);
  // Vissa citat passar bara i en viss fas.
  if (open) m.innerHTML = QUOTES.map((q, k) => quoteOk(k, V && V.phase) ? `<button data-a="q" data-q="${k}">${esc(q)}</button>` : '').join('');
}
document.addEventListener('pointerdown', e => { if (!$('saymenu').hidden && !e.target.closest('#saymenu,#saybtn')) sayMenu(false); });
// Tillfälligt meddelande. Göms med en timer, inte när animationen är klar: med "Minska rörelse"
// i telefonen spelas ingen animation, och då skulle meddelandet ligga kvar för alltid.
function flash(el, html, ms) {
  el.innerHTML = html; el.classList.remove('go'); void el.offsetWidth; el.classList.add('go');
  clearTimeout(el._t); el._t = setTimeout(() => unflash(el), ms);
}
function unflash(el) { clearTimeout(el._t); el.classList.remove('go'); el.innerHTML = ''; }
function alarm(t, s) { flash($('alarm'), `<b>${esc(t)}</b><span>${esc(s)}</span>`, 3600); }
function toast(t, ms = 2600) { const el = $('toast'); el.textContent = t; clearTimeout(toast.h); toast.h = setTimeout(() => { el.textContent = ''; }, ms); }
const send = m => conn && conn.send(m);
const act = a => send({ t: 'act', a });

function connect(code) {
  if (conn) conn.close();
  ROOM = null; V = null; PV = null; resetView();
  if (code !== 'LOKAL') $('homeerr').textContent = 'Ansluter…';
  conn = code === 'LOKAL' ? new Local() : new Remote(code);
  if (code !== 'LOKAL') history.replaceState(null, '', '#' + code);
}
function goHome(msg) {
  if (conn) conn.close(); conn = null; ROOM = null; V = null; PV = null;
  history.replaceState(null, '', location.pathname);
  show('home'); $('homeerr').textContent = msg || '';
}

function onMsg(m) {
  if (m.t === 'error') { goHome(m.msg); return; }
  if (m.t === 'left') { goHome(); return; }
  if (m.t === 'say') { if (V && QUOTES[m.q]) bubble(m.p, QUOTES[m.q]); return; }
  if (m.t !== 'state') return;
  ROOM = m.room; $('homeerr').textContent = '';
  PV = V; V = m.game; gotAt = Date.now();
  if (!V) { unflash($('ann')); unflash($('alarm')); show('lobby'); renderLobby(); closeOverlays(); return; }
  show('app');
  handleEvents(V.events || []);
  pending.clear();
  const st = ROOM.streak;
  if (st && lastStreak !== null && st.game !== lastStreak && V.phase === 'end' && st.n >= 2)
    alarm(st.n === 2 ? 'General-varning! ‼️' : (st.you ? 'Du blir' : st.name + ' blir') + ' general 🫡🫡', (st.you ? 'Du' : st.name) + ' är Pöse ' + st.n + ' gånger i rad');
  if (st) lastStreak = st.game;
  render();
}

function show(id) { for (const s of ['home', 'lobby', 'app']) $(s).hidden = s !== id; if (id === 'app') fit(); }
function closeOverlays() { $('ov').hidden = true; $('menu').hidden = true; }

// ---------------------------------------------------------------- startsida
$('name').value = NAME;
$('fan').innerHTML = [{ s: 'h', r: 13 }, { s: 's', r: 12 }, { s: 'd', r: 14 }].map((c, k) => cardH(c).replace('class="card', `style="transform:rotate(${(k - 1) * 14}deg) translateX(${(k - 1) * 30}px)" class="card`)).join('');
$('name').addEventListener('input', () => { NAME = $('name').value.trim().slice(0, 16); store.set('pose-name', NAME); });
$('code').addEventListener('input', () => { $('code').value = $('code').value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 5); });
$('code').addEventListener('keydown', e => { if (e.key === 'Enter') doAct('join'); });
function needName() {
  if (NAME) return false;
  $('homeerr').textContent = 'Skriv ditt namn först.'; $('name').focus(); return true;
}

// ---------------------------------------------------------------- lobby
function renderLobby() {
  const R = ROOM, local = R.code === 'LOKAL';
  $('ltitle').textContent = local ? 'Mot bottar' : 'Rum ' + R.code;
  $('sharebox').hidden = local;
  $('bigcode').textContent = R.code;
  const link = location.origin + location.pathname + '#' + R.code;
  $('link').textContent = link;
  if (document.activeElement !== $('lname')) $('lname').value = R.seats[R.you] ? R.seats[R.you].name : NAME;
  $('seatcount').textContent = `Spelare (${R.seats.length} av ${R.max})`;
  $('seatlist').innerHTML = R.seats.map((s, i) => {
    const tags = [];
    if (i === R.you) tags.push('<span class="tag">du</span>');
    if (s.host) tags.push('<span class="tag">värd</span>');
    if (s.bot) tags.push(R.host ? `<button class="tag lvl" data-a="lvl" data-i="${i}">Bott · ${s.bot === 'svar' ? 'svår' : 'lätt'}</button>` : `<span class="tag">Bott · ${s.bot === 'svar' ? 'svår' : 'lätt'}</span>`);
    if (!s.online) tags.push('<span class="tag off">frånkopplad</span>');
    const rm = R.host && i !== R.you && (s.bot || !s.online) ? `<button class="x" data-a="rm" data-i="${i}" aria-label="Ta bort ${esc(s.name)}">Ta bort</button>` : '';
    return `<li><span class="av" style="background:${COL[i % COL.length]}">${esc(s.name[0] || '?')}</span><b>${esc(s.name)}</b>${tags.join('')}${rm}</li>`;
  }).join('');
  $('botrow').hidden = !R.host;
  $('addbot').disabled = R.seats.length >= R.max;
  const ok = R.seats.length >= R.min && R.seats.length <= R.max;
  $('startbtn').hidden = !R.host;
  $('startbtn').disabled = !ok;
  $('startbtn').textContent = ok ? `Starta (${R.seats.length} spelare)` : `Minst ${R.min} spelare`;
  const host = R.seats.find(s => s.host);
  $('waittext').textContent = R.host ? (ok ? '' : 'Bjud in fler eller lägg till bottar.') : `Väntar på att ${host ? host.name : 'värden'} startar…`;
  $('lnotice').textContent = R.notice || '';
}
$('lname').addEventListener('change', () => { const n = $('lname').value.trim().slice(0, 16); if (n) { NAME = n; store.set('pose-name', n); $('name').value = n; send({ t: 'name', name: n }); } });

// ---------------------------------------------------------------- bordet
const sel = [], pending = new Set();
// Kort som skickats till servern göms direkt. Svarar servern inte (draget avvisades) visas de igen.
function addPending(k) { pending.add(k); setTimeout(() => { if (pending.delete(k) && V) render(); }, 1500); }
let seatKey = '', seen = new Set(), lastBoard = '', dropFrom = null, KS = 1, drag = null, autoKey = '';
function resetView() { seen = new Set(); lastBoard = ''; sel.length = 0; pending.clear(); $('seats').innerHTML = ''; seatKey = ''; lastStreak = null; unflash($('ann')); unflash($('alarm')); }

const me = () => V.you;
const nm = i => (i === me() ? 'Du' : V.names[i]);
const topCard = () => { const t = V.table, p = t[t.length - 1]; return p ? p.cards[p.cards.length - 1] : null; };
const beats = (c, t) => !t || (c.s === t.s ? c.r > t.r : c.s === V.trumpSuit);
const ladder = cs => cs.every((c, k) => !k || (c.s === cs[0].s && c.r === cs[k - 1].r + 1));
const canSpa = c => V.phase === 1 && V.pot.some(x => x.c.r === c.r);
const myHand = () => V.hand.filter(c => !pending.has(K(c)));
const selCards = () => sel.map(k => V.hand.find(x => K(x) === k)).filter(Boolean);
const validSel = cs => { if (!cs.length) return false; const s = [...cs].sort((a, b) => a.r - b.r); return ladder(s) && beats(s[0], topCard()); };
const pickCards = () => V.table.slice(0, V.groups[0] || 0).flatMap(x => x.cards);
const myTurn = () => V.turn === me();

// placering runt bordet (rummet ritas i 360×391 och skalas)
function seatPos(rel, k) {
  const st = k <= 5 ? 168 : 192, sp = k <= 5 ? 156 : 204;
  const th = (k === 1 ? 90 : st - (rel - 1) * sp / (k - 1)) * Math.PI / 180;
  let x = 180 + 150 * Math.cos(th), y = 196 - 170 * Math.sin(th);
  x = Math.max(44, Math.min(316, x));
  return { x, y, side: x < 150 ? 'l' : x > 210 ? 'r' : 'c' };
}
const ptOf = el => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
const seatPt = i => i === me() ? (() => { const r = $('hand').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 40 }; })() : ptOf($('av-' + i));

function flyIn(el, src) {
  if (RM.matches || !src || !el.animate) return;
  const r = el.getBoundingClientRect(), q = el.closest('#room') ? KS : 1, dx = (src.x - (r.left + r.width / 2)) / q, dy = (src.y - (r.top + r.height / 2)) / q;
  el.animate([{ transform: `translate(${dx}px,${dy}px) rotate(-30deg) scale(.5)`, opacity: .7 }, { transform: 'none', opacity: 1 }], { duration: 440, easing: 'cubic-bezier(.2,.75,.25,1)' });
}
// Tungt kort (dam, kung, ess) som läggs i fas 1: kortet lyfts, smäller ned och dammet yr. Inte vid spä.
const HEAVY = { 12: { s: 1.18, dust: 6, shake: 0, ring: 0, ms: 520 }, 13: { s: 1.35, dust: 11, shake: 3, ring: 1, ms: 620 }, 14: { s: 1.6, dust: 20, shake: 7, ring: 1, ms: 760 } };
function slam(el, src, r, noImpact) {
  const H = HEAVY[r];
  if (RM.matches || !el.animate) return;
  if (!H) return flyIn(el, src);
  const rc = el.getBoundingClientRect(), q = el.closest('#room') ? KS : 1;
  const dx = src ? (src.x - (rc.left + rc.width / 2)) / q : 0, dy = src ? (src.y - (rc.top + rc.height / 2)) / q : -120;
  el.animate([
    { transform: `translate(${dx}px,${dy}px) rotate(-24deg) scale(.55)`, opacity: .8, offset: 0 },
    { transform: `translate(0,-26px) rotate(-4deg) scale(${H.s})`, opacity: 1, offset: .6, easing: 'cubic-bezier(.6,0,.9,.4)' },
    { transform: 'none', offset: .8, easing: 'ease-out' },
    { transform: `scale(${1 + (H.s - 1) * .08},${1 - (H.s - 1) * .08})`, offset: .87 },
    { transform: 'none', offset: 1 }
  ], { duration: H.ms, easing: 'linear' });
  if (!noImpact) setTimeout(() => impact(el, H, r), H.ms * .8);
}
function impact(el, H, r) {
  const rc = el.getBoundingClientRect(), x = rc.left + rc.width / 2, y = rc.bottom - rc.height * .12;
  for (let k = 0; k < H.dust; k++) {
    const d = document.createElement('div'); d.className = 'dust';
    const a = (k / H.dust) * Math.PI * 2 + Math.random() * .5, sp = (r === 14 ? 70 : r === 13 ? 48 : 30) * (.6 + Math.random() * .7);
    const sz = (r === 14 ? 34 : r === 13 ? 24 : 16) * (.7 + Math.random() * .6);
    d.style.cssText = `left:${x}px;top:${y}px;--d:${sz.toFixed(0)}px`;
    document.body.appendChild(d);
    const an = d.animate([{ transform: 'translate(0,0) scale(.4)', opacity: .95 }, { transform: `translate(${(Math.cos(a) * sp).toFixed(0)}px,${(Math.sin(a) * sp * .45 - 10).toFixed(0)}px) scale(1.6)`, opacity: 0 }], { duration: 520 + Math.random() * 380, easing: 'cubic-bezier(.15,.7,.3,1)', fill: 'forwards' });
    an.onfinish = () => d.remove();
  }
  if (H.ring) {
    const s = document.createElement('div'); s.className = 'shock'; s.style.cssText = `left:${x}px;top:${y}px`; document.body.appendChild(s);
    const an = s.animate([{ transform: 'scale(.6)', opacity: .9 }, { transform: `scale(${r === 14 ? 4.2 : 2.8})`, opacity: 0 }], { duration: r === 14 ? 520 : 420, easing: 'ease-out', fill: 'forwards' });
    an.onfinish = () => s.remove();
  }
  if (H.shake) {
    const m = H.shake;
    $('room').animate([{ translate: '0 0' }, { translate: `${-m}px ${m * .6}px` }, { translate: `${m * .8}px ${-m * .4}px` }, { translate: `${-m * .5}px ${m * .3}px` }, { translate: `${m * .25}px 0` }, { translate: '0 0' }], { duration: r === 14 ? 380 : 280, easing: 'ease-out' });
  }
  if (r === 14 && navigator.vibrate) try { navigator.vibrate(35); } catch (_) {}
}
function flyOut(els, dest) {
  if (RM.matches) return;
  els.forEach((el, k) => {
    const r = el.getBoundingClientRect(), d = typeof dest === 'function' ? dest(k) : dest; if (!d || !r.width) return;
    const g = el.cloneNode(true); g.removeAttribute('data-pk');
    g.style.cssText = `position:fixed;left:${r.left}px;top:${r.top}px;margin:0;z-index:15;pointer-events:none;--w:${el.offsetWidth * (el.closest('#room') ? KS : 1)}px`;
    document.body.appendChild(g);
    const an = g.animate([{ transform: 'none', opacity: 1 }, { transform: `translate(${d.x - (r.left + r.width / 2)}px,${d.y - (r.top + r.height / 2)}px) scale(.35)`, opacity: .2 }], { duration: 460, delay: k * 35, easing: 'cubic-bezier(.55,0,.8,.2)', fill: 'forwards' });
    an.onfinish = () => g.remove();
  });
}
function srcOf(k) {
  if (dropFrom && dropFrom.k === k) { const d = dropFrom; dropFrom = null; return d; }
  if (V.phase === 1) { const x = V.pot.find(x => K(x.c) === k); if (!x) return null; if (x.ch) return ptOf($('pile')) || ptOf($('board')); return seatPt(x.p); }
  const pl = V.table.find(pl => pl.cards.some(c => K(c) === k)); return pl ? seatPt(pl.p) : null;
}
function announce(t) { flash($('ann'), t, 3000); }

function handleEvents(evs) {
  for (const e of evs) {
    if (e.t === 'collect') flyOut([...$('board').querySelectorAll('.pi .card')], k => seatPt(e.to[k % e.to.length]));
    else if (e.t === 'pick') flyOut([...$('board').querySelectorAll('.grp:first-child .card')], seatPt(e.p));
    else if (e.t === 'gone') flyOut([...$('board').querySelectorAll('.grp .card')], ptOf($('gone').querySelector('.gst')) || { x: innerWidth + 80, y: innerHeight / 2 });
    else if (e.t === 'trump') {
      const el = $('pile').querySelector('.card'); if (el) { el.classList.add('gold'); flyOut([el], seatPt(e.p)); }
      announce(e.p === me() ? 'Du tog trumfkortet!' : esc(V.names[e.p]) + ' tog trumfkortet!');
    } else if (e.t === 'spa') bubble(e.p, 'Spär ' + ({ 11: 'en knekt', 12: 'en dam', 13: 'en kung', 14: 'ett ess' }[e.r] || `en ${e.r}a`));
    else if (e.t === 'out') toast((e.p === me() ? 'Du' : V.names[e.p]) + ' gick ut!');
  }
}

function seatH(i, small) {
  const ph = V.phase, online = !ROOM.seats[i] || ROOM.seats[i].online;
  let sub, minis = '';
  if (!online) sub = 'frånkopplad';
  else if (ph === 1) { sub = 'Samlat ' + V.won[i]; minis = '<span class="mini"></span>'.repeat(V.hands[i]); }
  else if (ph === 'rev') sub = 'Samlat ' + V.won[i];
  else { sub = V.loser === i ? 'Pöse!' : V.out[i] ? 'Ute' : V.hands[i] + ' kort'; if (!V.out[i]) minis = '<span class="mini"></span>'.repeat(Math.min(7, V.hands[i])); }
  const trc = ph === 1 && V.trumpSeat === i ? '<div class="trc"><div class="card back gold"></div><span>Trumf</span></div>' : '';
  if (small) {
    const bd = !online ? '!' : ph === 1 || ph === 'rev' ? V.won[i] : V.loser === i ? 'Pöse' : V.out[i] ? 'ute' : V.hands[i];
    return `${trc}<span class="av" id="av-${i}" style="background:${COL[i % COL.length]}">${esc(V.names[i][0] || '?')}<b class="bd">${bd}</b></span><span class="nm">${esc(V.names[i])}</span>`;
  }
  return `${trc}<span class="av" id="av-${i}" style="background:${COL[i % COL.length]}">${esc(V.names[i][0] || '?')}</span><span class="nm">${esc(V.names[i])}</span><small>${sub}</small><div class="minis">${minis}</div>`;
}
const rot = c => ((c.r * 7 + 'shcd'.indexOf(c.s) * 5) % 9 - 4) * 1.7;
function potH() {
  // Större kort i potten; får de inte plats på en rad läggs de i två rader (de senaste längst fram).
  const n = V.pot.length; if (!n) return '';
  const bw = $('board').clientWidth || 340, cw = V.n > 4 ? 60 : 68, W = Math.min(bw * 0.6, V.n > 4 ? 190 : 214), minStep = cw * 0.42;
  const rows = n > 1 && (W - cw) / (n - 1) < minStep ? 2 : 1, per = Math.ceil(n / rows);
  const step = per > 1 ? Math.min(cw * 0.5, (W - cw) / (per - 1)) : 0, dy = Math.round(cw * 0.74);
  const width = cw + step * (per - 1), ch = Math.round(cw * 1.42);
  return `<div class="pot" style="width:${width.toFixed(0)}px;--cw:${cw}px;--ph:${ch + 20 + (rows - 1) * dy}px">${V.pot.map((x, k) => {
    const r = k < per ? 0 : 1, j = r ? k - per : k, x0 = r ? (per - (n - per)) * step / 2 : 0;
    return `<div class="pi${x.k === 's' ? ' sp' : ''}" data-pk="${K(x.c)}" style="left:${(x0 + j * step).toFixed(1)}px;top:${4 + r * dy}px;transform:rotate(${rot(x.c)}deg)">${cardH(x.c)}</div>`;
  }).join('')}</div>`;
}
function fightTxt() {
  if (V.phase !== 1 || !(V.stage === 'play' || V.stage === 'judge')) return '';
  if (V.fight) return 'Slåss! ' + V.fighters.map(nm).join(' mot ');
  const n = {}; V.plays.forEach(x => n[x.c.r] = (n[x.c.r] || 0) + 1);
  const pr = Object.keys(n).filter(r => n[r] > 1).map(Number); if (!pr.length) return '';
  const r = Math.max(...pr); return 'Slåss! ' + V.plays.filter(x => x.c.r === r).map(x => nm(x.p)).join(' mot ');
}
let revSeen = {}, splitSeen = {};
function splitH() {
  // Lika i slutet av fas 1: potten delas ut öppet, vartannat kort, till dem som slogs.
  const D = V.sd;
  const blocks = D.to.map(i => {
    const d = D.dealt[i] || [], was = splitSeen[i] || 0;
    return `<div class="skb"><div class="skh"><span class="av" style="background:${COL[i % COL.length]}">${esc(V.names[i][0])}</span><div><b>${esc(nm(i))}</b><span>${d.length ? 'får ' + d.length + ' kort' : 'väntar'}</span></div></div><div class="sk2 big">${d.map((c, k) => cardH(c, k >= was ? 'nw' : '')).join('')}</div></div>`;
  }).join('');
  D.to.forEach(i => splitSeen[i] = (D.dealt[i] || []).length);
  return `<div class="panel"><h2>${D.done ? 'Potten är delad' : 'Lika – potten delas'}</h2><p class="trl">Korten tog slut under slåss. De ${D.total} korten blandas och delas ut vartannat.</p>${blocks}</div>`;
}
function skitH() {
  // Under utdelningen: bara de som får skit, med stor ikon och stora kort. Nya kort poppar in.
  const R = V.rev, tc = V.trumpCard, big = R.fails.length <= 2;
  const one = R.one ? `<p class="note">Bara en under gränsen: alla femmor och trumf 2–6 delas ut${R.outN ? `, och ${R.outN} andra 2–4:or läggs i vändhögen` : ''}.</p>` : '';
  const blocks = R.fails.map(i => {
    const d = R.dealt[i] || [], was = revSeen[i] || 0;
    return `<div class="skb"><div class="skh"><span class="av" style="background:${COL[i % COL.length]}">${esc(V.names[i][0])}</span><div><b>${esc(nm(i))}</b><span>${d.length ? 'får ' + d.length + ' skitkort' : 'väntar på skit'}</span></div></div><div class="sk2${big ? ' big' : ''}">${d.map((c, k) => cardH(c, k >= was ? 'nw' : '')).join('')}</div></div>`;
  }).join('');
  R.fails.forEach(i => revSeen[i] = (R.dealt[i] || []).length);
  return `<div class="panel"><h2>${R.done ? 'Skiten är utdelad' : 'Skiten delas ut'}</h2><p class="trl">Trumf <b>${SN[tc.s]}</b> · gränsen ${R.lim} kort${R.done ? ' · fas 2 börjar strax' : ''}</p>${blocks}${one}</div>`;
}
function revH() {
  const R = V.rev, tc = V.trumpCard, o = V.trumpOwner;
  if (R.fails.length && (R.dealing || R.done)) return skitH();
  revSeen = {};
  const rows = V.names.map((_, i) => {
    const f = R.fails.includes(i), d = R.dealt[i] || [];
    return `<div class="row"><span class="av" style="background:${COL[i % COL.length]}">${esc(V.names[i][0])}</span><div class="rc"><b>${esc(nm(i))}</b> <span>${R.counts[i]} kort · ${f ? '<em class="bad">under gränsen</em>' : 'klarar sig'}${d.length ? ' · får ' + d.length + ' skitkort' : ''}</span>${d.length ? `<div class="sk">${d.map(c => cardH(c)).join('')}</div>` : ''}</div></div>`;
  }).join('');
  const one = R.one ? ' Bara en under gränsen: alla femmor och trumf 2–6 delas ut' + (R.outN ? `, och ${R.outN} andra 2–4:or läggs i vändhögen.` : '.') : '';
  const note = (!R.fails.length ? 'Alla klarade gränsen, så ingen skit delas ut. Fas 2 börjar strax.' : R.done ? 'Skiten är utdelad. Fas 2 börjar strax.' : R.dealing ? 'Skiten delas ut öppet, ett kort i taget medurs.' : 'Alla 2–5:or och trumf-6:an tas ur allas högar och delas ut till dem under gränsen.') + one;
  return `<div class="panel"><div class="tc">${cardH(tc, 'big')}<div><h2>${o === me() ? 'Ditt' : esc(V.names[o]) + 's'} trumfkort</h2><p>Trumf är <b>${SN[tc.s]}</b>. Gränsen är <b>${R.lim} kort</b>.</p></div></div>${rows}<p class="note">${note}</p></div>`;
}
function endH() {
  const l = V.loser;
  const btn = (ROOM.host ? '<button class="pri" data-a="again">Spela igen</button>' : '') + '<button data-a="tolobby">Till lobbyn</button>';
  const why = V.forfeit >= 0 ? (V.forfeit === me() ? 'Du tappade anslutningen eller lämnade partiet.' : esc(V.names[V.forfeit]) + ' tappade anslutningen eller lämnade partiet.') : l === me() ? 'Du satt kvar med kort sist.' : 'Du klarade dig!';
  return `<div class="panel"><h2>${l === me() ? 'Du är Pöse!' : l >= 0 ? esc(V.names[l]) + ' är Pöse!' : 'Slut'}</h2><p>${why}</p>${V.outs.length ? `<p class="note">Ordning ut: ${V.outs.map((i, k) => (k + 1) + '. ' + esc(nm(i))).join(' · ')}</p>` : ''}${ROOM.host ? '' : '<p class="note">Värden kan starta ett nytt parti.</p>'}<div class="acts">${btn}</div></div>`;
}

function render() {
  if (!V) return;
  const ph = V.phase, TS = V.trumpSuit, i0 = me(), n = V.n, hand = myHand();
  for (let k = sel.length - 1; k >= 0; k--) if (!hand.some(c => K(c) === sel[k])) sel.splice(k, 1);
  // platser
  const S = $('seats'), opp = n - 1, small = opp > 5;
  $('room').classList.toggle('many', small); $('room').classList.toggle('p1', ph === 1);
  // Byggs om även när antalet är detsamma men min plats har ändrats (t.ex. en bott har tagits bort).
  if (seatKey !== i0 + '/' + n) { seatKey = i0 + '/' + n; S.innerHTML = Array.from({ length: opp }, (_, r) => `<div class="seat" id="seat-${(i0 + r + 1) % n}"></div>`).join(''); }
  // Inget från förra partiet får synas i ett nytt.
  if (ph !== 1 || V.trumpSeat < 0) unflash($('ann'));
  if (ph !== 'end') unflash($('alarm'));
  for (let r = 1; r <= opp; r++) {
    const i = (i0 + r) % n, el = $('seat-' + i), p = seatPos(r, opp);
    el.style.left = p.x + 'px'; el.style.top = p.y + 'px';
    const online = !ROOM.seats[i] || ROOM.seats[i].online;
    el.className = 'seat side-' + p.side + (small ? ' small' : '') + (V.turn === i ? ' on' : '') + (ph !== 1 && ph !== 'rev' && V.out[i] ? ' out' : '') + (online ? '' : ' off');
    const h = seatH(i, small); if (el.innerHTML !== h) el.innerHTML = h;
  }
  // plockhög, trumf, vända kort
  const dl = V.dl ? gotAt + V.dl : 0;
  let pile = '';
  if (ph === 1 && V.pile) { const L = Math.min(6, Math.ceil(V.pile / 7)); pile = Array.from({ length: L }, (_, k) => `<div class="card back" style="left:${-k * 1.5}px;top:${-k * 1.5}px"></div>`).join('') + `<b>${V.pile}</b>` + (dl && hand.length < 3 ? `<i class="tbar"><s style="animation-duration:${Math.max(0, dl - Date.now())}ms"></s></i>` : ''); }
  if ($('pile').innerHTML !== pile) $('pile').innerHTML = pile;
  $('pile').classList.toggle('can', ph === 1 && V.pile > 0 && hand.length < 3);
  const p2 = ph === 2 || ph === 'end';
  const tb = p2 && TS ? `<div class="tp">Trumf <em class="${red({ s: TS }) ? 'r' : ''}">${SYM[TS]}</em> ${SN[TS]}</div>` : '';
  if ($('trumpbox').innerHTML !== tb) $('trumpbox').innerHTML = tb;
  const gn = V.gone || 0, gh = p2 ? `<div class="gst">${gn ? Array.from({ length: Math.min(4, Math.ceil(gn / 6)) }, (_, k) => `<div class="card back" style="left:${-k * 2}px;top:${-k * 2}px"></div>`).join('') : '<div class="gempty"></div>'}<b>${gn}</b></div><span>Vända</span>` : '';
  if ($('gone').innerHTML !== gh) $('gone').innerHTML = gh;
  const ft = fightTxt(); if ($('fight').textContent !== ft) $('fight').textContent = ft;
  // mitten
  let board = '', msg = '', sub = '';
  if (ph === 1) {
    board = potH();
    if (canVand()) board = board.replace('<div class="pot"', '<div class="pot vand"');
    if (V.stage === 'won') { msg = V.split ? 'Korten tog slut, potten delas' : V.winner === i0 ? 'Du vann potten!' : V.names[V.winner] + ' vinner potten'; if (V.winner === i0 && !V.split) sub = 'Spä gärna mer först, tryck sedan på potten för att vända.'; else if (!V.split) sub = V.names[V.winner] + ' vänder snart.'; }
    else if (V.stage === 'judge') msg = '';
    else msg = myTurn() ? 'Din tur' : '';
    if (V.stage === 'play' && myTurn()) sub = (V.fight ? 'Högst kort vinner hela potten. ' : '') + 'Dra ett kort till bordet' + (V.pile >= 2 ? ', eller chansa från högen.' : '.');
    if (!myTurn() && hand.some(canSpa)) sub = 'Du kan spä! Dubbeltryck på ett markerat kort.';
    if (V.pile && hand.length < 3) sub = 'Tryck på plockhögen inom 2 sekunder!';
  } else if (p2) {
    const g = V.groups; let k = 0;
    const lastKeys = V.last && V.last.t === 'lade' ? V.last.cards.map(K) : [];
    board = `<div id="cnt">${V.turning ? (V.flipped ? 'Bordet vänds' : `Lägg ${V.table.length} av ${V.cnt} – bordet vänds`) : V.table.length ? `Lägg ${V.table.length} av ${V.cnt}` : 'Öppen gata'}</div><div id="tbl">${g.map(gn => { const cs = V.table.slice(k, k += gn).flatMap(x => x.cards); return `<div class="grp${cs.length > 1 ? ' lad' : ''}${k === g[0] && canPick() ? ' pk' : ''}">${cs.map(c => V.turning && V.flipped ? '<div class="card back"></div>' : cardH(c, (c.s === TS ? 'trf' : '') + (lastKeys.includes(K(c)) ? ' new' : ''), 0, 1)).join('')}</div>`; }).join('')}</div>${V.last ? `<div id="last">${esc(nm(V.last.p))} ${V.last.t} ${V.last.cards.map(ct).join(' ')}</div>` : ''}`;
    msg = ph === 'end' ? 'Spelet är slut' : V.turning ? '' : myTurn() ? 'Din tur' : '';
    if (ph === 2 && myTurn() && !V.turning) {
      const t = topCard();
      sub = t ? `Slå ${ct(t)} med högre ${SN[t.s]}${t.s !== TS ? ' eller trumf' : ''}, eller dra ${pickCards().length > 1 ? 'understa stegen' : 'understa kortet'} hit för att plocka.` : 'Öppen gata: dra valfritt kort till bordet. Markera flera för en stege.';
      if (sel.length && myHand().some(isCand)) sub = 'Kort med streckad ram kan läggas till i stegen. Dra till bordet för att spela.';
      if (sel.length && !validSel(selCards())) sub = 'Korten måste bilda en stege i samma färg.';
    }
  }
  if (board !== lastBoard) {
    lastBoard = board; $('board').innerHTML = board;
    const now = new Set();
    // Fas 2: en stege på minst tre kort lagd från handen i ett drag smäller ned (inte när stegar byggs ihop på bordet).
    const lad = ph === 2 && V.last && V.last.t === 'lade' && V.last.cards.length >= 3 ? V.last.cards.map(K) : [];
    const lvl = lad.length <= 4 ? 12 : lad.length <= 6 ? 13 : 14, slammed = [];
    $('board').querySelectorAll('[data-pk]').forEach(el => {
      const k = ph + el.dataset.pk; now.add(k);
      if (seen.has(k)) return;
      if (lad.includes(el.dataset.pk)) { slam(el, srcOf(el.dataset.pk), lvl, true); slammed.push(el); return; }
      const x = ph === 1 && el.classList.contains('pi') ? V.pot.find(x => K(x.c) === el.dataset.pk) : null;
      if (x && x.k !== 's' && x.c.r >= 12) slam(el.firstElementChild, srcOf(el.dataset.pk), x.c.r);
      else flyIn(el.classList.contains('pi') ? el.firstElementChild : el, srcOf(el.dataset.pk));
    });
    seen = now;
    if (slammed.length && !RM.matches) setTimeout(() => impact(slammed[Math.floor(slammed.length / 2)].closest('.grp') || slammed[0], HEAVY[lvl], lvl), HEAVY[lvl].ms * .8);
  }
  const gone = ph !== 'end' ? ROOM.seats.findIndex((s, i) => i !== i0 && !s.bot && !s.online && !(V.out && V.out[i])) : -1;
  if (gone >= 0) sub = `${V.names[gone]} har tappat anslutningen. Kommer hen inte tillbaka inom ${ROOM.dropSec || 15} sekunder blir hen Pöse.`;
  if (msg === 'Din tur') msg = '';
  if (V.chq) sub = V.chq.p === i0 ? `Du chansade ${ct(V.chq.c)}, som finns i potten. Välj Lägg eller Spä.` : '';
  $('sub').textContent = hint || sub || msg; hint = '';
  // chansat kort som går att spä: välj lägg eller spä
  const cq = V.chq && ph === 1 ? `${V.chq.p === i0 ? '<button class="cb" data-a="chlagg">Lägg</button>' : ''}${cardH(V.chq.c, 'chc')}${V.chq.p === i0 ? '<button class="cb" data-a="chspa">Spä</button>' : ''}` : '';
  if ($('chq').innerHTML !== cq) $('chq').innerHTML = cq;
  $('chq').hidden = !cq;
  if (!$('logp').hidden) renderLog();
  // min hand
  const H = $('hand');
  if (ph === 1) {
    $('mehead').innerHTML = `<span>${myTurn() && V.stage === 'play' ? 'Din tur · ' : 'Du · '}samlade kort: ${V.won[i0]}</span>${V.trumpSeat === i0 ? '<span class="mytr"><span class="card back gold"></span> Du har trumfkortet</span>' : ''}`;
    H.className = '';
    H.innerHTML = hand.map(c => cardH(c, (sel.includes(K(c)) ? 'sel' : canSpa(c) ? 'ok' : '') + (drag && drag.g && drag.keys.includes(K(c)) ? ' lift' : ''), 1)).join('');
  } else if (p2) {
    $('mehead').innerHTML = `<span>${myTurn() && !V.turning && ph === 2 ? 'Din tur · ' : 'Du · '}${V.out[i0] ? (V.loser === i0 ? 'Pöse!' : 'ute') : hand.length + ' kort'}</span>`;
    const t = topCard(), my = ph === 2 && myTurn() && !V.turning; let prev = null;
    H.className = 'p2' + (sel.length && my ? ' hassel' : '');
    H.innerHTML = '<div class="hrow">' + hand.map(c => { const cl = []; if (prev && prev !== c.s) cl.push('gap'); prev = c.s; if (c.s === TS) cl.push('trf'); if (my && t) cl.push(beats(c, t) ? 'pl' : 'dim'); if (sel.includes(K(c))) cl.push('sel'); else if (my && sel.length && isCand(c)) cl.push('cand'); if (drag && drag.g && drag.keys.includes(K(c))) cl.push('lift'); return cardH(c, cl.join(' '), 1); }).join('') + '</div>';
  } else { $('mehead').innerHTML = '<span>Du</span>'; H.className = ''; H.innerHTML = ''; }
  $('me').classList.toggle('on', myTurn() && !(ph === 2 && V.turning));
  {
    const av = H.clientHeight - 18;
    if (av > 0) {
      H.style.setProperty('--hw', Math.max(46, Math.min(76, av / 1.42)).toFixed(1) + 'px');
      const nn = hand.length, gs = new Set(hand.map(c => c.s)).size, w = Math.max(50, Math.min(66, (av - 12) / 1.42)), W = H.clientWidth - 26, st = nn > 1 ? Math.max(18, Math.min(w * 0.62, (W - w - (gs - 1) * 12) / (nn - 1))) : w;
      H.style.setProperty('--hw2', w.toFixed(1) + 'px'); H.style.setProperty('--ov', (st - w).toFixed(1) + 'px');
    }
  }
  const ak = V.turn + ':' + V.table.length + ':' + hand.length;
  if (ph === 2 && myTurn() && !V.turning && H.scrollWidth > H.clientWidth && autoKey !== ak) { autoKey = ak; const el = H.querySelector('.card:not(.dim)'); if (el) { const hr = H.getBoundingClientRect(), r = el.getBoundingClientRect(); H.scrollLeft += r.left - hr.left - 24; } }
  moreH();
  if (!(ph === 1 && V.sd)) splitSeen = {};
  const ov = ph === 'rev' ? revH() : ph === 'end' ? endH() : ph === 1 && V.sd ? splitH() : '';
  if ($('ov').innerHTML !== ov) $('ov').innerHTML = ov;
  $('ov').hidden = !ov;
}
let hint = '';
function renderLog() { $('logl').innerHTML = (V ? V.log : []).slice().reverse().map(t => '<li>' + esc(t) + '</li>').join(''); }
function moreH() { const H = $('hand'); H.classList.toggle('more', H.classList.contains('p2') && H.scrollLeft + H.clientWidth < H.scrollWidth - 2); }
$('hand').addEventListener('scroll', moreH, { passive: true });

function fit() {
  const st = $('stage'), w = st.clientWidth, hh = st.clientHeight; if (!w || !hh) return;
  KS = Math.max(0.3, Math.min(w / 360, hh / 391, 1.6));
  const r = $('room'); r.style.setProperty('--k', KS); r.style.top = Math.max(0, (hh - 391 * KS) / 2) + 'px';
}
try { new ResizeObserver(() => { fit(); if (V) render(); }).observe($('stage')); } catch (_) { addEventListener('resize', fit); }

// ---------------------------------------------------------------- styrning
// Hela stegen (sammanhängande kort i samma färg på handen) som kortet ingår i, lägst först.
function runOf(c) {
  const h = myHand().filter(x => x.s === c.s), has = r => h.some(x => x.r === r);
  let lo = c.r, hi = c.r; while (has(lo - 1)) lo--; while (has(hi + 1)) hi++;
  const out = []; for (let r = lo; r <= hi; r++) out.push(K(h.find(x => x.r === r))); return out;
}
// Kort som kan förlänga den markerade stegen (ett steg under eller över, samma färg).
function isCand(c) {
  const cs = selCards(); if (!cs.length || cs.some(x => x.s !== c.s)) return false;
  const lo = Math.min(...cs.map(x => x.r)), hi = Math.max(...cs.map(x => x.r));
  return c.r === hi + 1 || (c.r === lo - 1 && beats(c, topCard()));
}
function tap(k) {
  const c = V.hand.find(x => K(x) === k); if (!c) return;
  if (V.phase === 1) { const was = sel[0] === k; sel.length = 0; if (!was) sel.push(k); return render(); }
  if (V.phase === 2 && myTurn() && !V.turning) {
    if (!beats(c, topCard())) return;
    if (sel.includes(k)) {
      // Tryck på ett markerat kort: det avmarkeras. Lägst i stegen: bara det kortet tas bort.
      // Annars tas även korten ovanför bort, så att det som är kvar alltid är en hel stege.
      const cs = selCards(), low = cs.every(x => x.r >= c.r);
      const keep = cs.filter(x => low ? x.r > c.r : x.r < c.r).map(K); sel.length = 0; sel.push(...keep);
    } else if (isCand(c)) {
      // Kortet precis under eller över markeringen: lägg till det i stegen.
      sel.push(k);
    } else if (c.s === V.trumpSuit) {
      // Trumf: börja med bara det kortet; grannarna visas sedan som förslag att lägga till.
      sel.length = 0; sel.push(k);
    } else {
      // Tryck på ett nytt kort: hela stegen det sitter i markeras.
      sel.length = 0; sel.push(...runOf(c));
    }
    render();
  }
}
let lastTap = { k: null, t: 0 };
function spaTap(k) {
  const c = V.hand.find(x => K(x) === k);
  if (V.phase !== 1 || !c) return;
  if (canSpa(c)) { addPending(k); sel.length = 0; act({ t: 'spa', k }); render(); return; }
  hint = 'Du kan bara spä kort med samma valör som ett kort i potten.'; render();
}
function tapOrDouble(k) {
  // Dubbeltryck betyder spä och finns bara i fas 1; i fas 2 räknas varje tryck.
  if (V.phase !== 1) return tap(k);
  const now = Date.now();
  if (lastTap.k === k && now - lastTap.t < 380) { lastTap = { k: null, t: 0 }; return spaTap(k); }
  lastTap = { k, t: now }; tap(k);
}
function dropCard(k, keys = [k]) {
  const c = V.hand.find(x => K(x) === k); if (!c) return;
  if (V.phase === 1) {
    if (V.chq && V.chq.p === me()) { hint = 'Välj Lägg eller Spä för det chansade kortet först.'; return render(); }
    if (V.stage === 'play' && myTurn()) { addPending(k); sel.length = 0; act({ t: 'play', k }); return render(); }
    // Spä görs bara med dubbeltryck, aldrig genom att dra.
    hint = canSpa(c) ? 'Dubbeltryck på kortet för att spä.' : 'Vänta på din tur.'; return render();
  }
  if (V.phase === 2 && myTurn() && !V.turning) {
    // Spela exakt de kort som drogs.
    const cs = keys.map(q => V.hand.find(x => K(x) === q)).filter(Boolean);
    if (validSel(cs)) { cs.forEach(x => addPending(K(x))); act({ t: 'lagg', ks: cs.map(K) }); sel.length = 0; return render(); }
    hint = cs.length > 1 ? 'Korten måste bilda en stege i samma färg.' : ct(c) + ' slår inte ' + ct(topCard()) + '.'; render();
  }
}
const overTable = e => e.clientY < $('me').getBoundingClientRect().top;
const H = $('hand');
function endDrag(e, cancel) {
  if (!drag) return; const d = drag; drag = null;
  try { H.releasePointerCapture(d.id); } catch (_) {}
  if (d.g) { d.g.remove(); $('room').classList.remove('drop'); if (!cancel && overTable(e)) { dropFrom = { k: d.k, x: e.clientX, y: e.clientY }; dropCard(d.k, d.keys); } else render(); }
  else if (!cancel) tapOrDouble(d.k);
}
H.addEventListener('pointerdown', e => {
  const el = e.target.closest('[data-k]'); if (!el || e.button > 0 || drag || !V) return;
  const k0 = el.dataset.k, c0 = V.hand.find(x => K(x) === k0);
  let keys = [k0], setSel = false;
  // Finns en markering gäller den, även om bara ett kort är kvar. Tar man tag i ett grannkort följer det med.
  if (V.phase === 2 && sel.includes(k0)) keys = selCards().sort((a, b) => a.r - b.r).map(K);
  else if (V.phase === 2 && myTurn() && !V.turning && c0 && c0.s !== V.trumpSuit && isCand(c0)) {
    keys = [...selCards(), c0].sort((a, b) => a.r - b.r).map(K); setSel = true;
  }
  else if (V.phase === 2 && myTurn() && !V.turning && c0 && c0.s !== V.trumpSuit && beats(c0, topCard())) {
    // Dra ett kort som inte är trumf: hela stegen följer med, som när man trycker.
    keys = runOf(c0); setSel = keys.length > 1;
  }
  const multi = keys.length > 1;
  const html = multi ? keys.map(k => { const c = V.hand.find(x => K(x) === k); return cardH(c, c.s === V.trumpSuit ? 'trf' : ''); }).join('') : el.outerHTML;
  drag = { k: k0, keys, x: e.clientX, y: e.clientY, id: e.pointerId, g: null, html, setSel };
  try { H.setPointerCapture(e.pointerId); } catch (_) {}
});
H.addEventListener('pointermove', e => {
  if (!drag || e.pointerId !== drag.id) return;
  if (!drag.g) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 10) return;
    if (!(V.phase === 1 || (V.phase === 2 && myTurn()))) { drag.dead = 1; return; }
    if (drag.dead) return;
    if (drag.setSel) { sel.length = 0; sel.push(...drag.keys); }
    const g = document.createElement('div'); g.className = 'ghost'; g.innerHTML = drag.html; document.body.appendChild(g); drag.g = g; render();
  }
  drag.g.style.left = e.clientX + 'px'; drag.g.style.top = e.clientY + 'px';
  $('room').classList.toggle('drop', overTable(e));
});
H.addEventListener('pointerup', e => { if (drag && e.pointerId === drag.id) endDrag(e, !!drag.dead); });
H.addEventListener('pointercancel', e => { if (drag && e.pointerId === drag.id) endDrag(e, true); });
H.addEventListener('contextmenu', e => e.preventDefault());

// bordet: dra understa kortet/stegen till handen = plocka, tryck på potten = vänd
function canPick() { return V && V.phase === 2 && myTurn() && !V.turning && V.table.length > 0; }
function canVand() { return V && V.phase === 1 && V.stage === 'won' && V.winner === me() && !V.split; }
let bd = null;
const BD = $('board');
const overHand = e => e.clientY > $('me').getBoundingClientRect().top - 10;
BD.addEventListener('pointerdown', e => {
  if (bd || e.button > 0 || !V) return;
  if (canVand() && e.target.closest('.pot')) { act({ t: 'vand' }); return; }
  const gEl = e.target.closest('.grp.pk'); if (!gEl || !canPick()) return;
  e.preventDefault();
  bd = { x: e.clientX, y: e.clientY, id: e.pointerId, g: null, el: gEl };
  try { gEl.setPointerCapture(e.pointerId); } catch (_) {}
});
document.addEventListener('pointermove', e => {
  if (!bd || e.pointerId !== bd.id) return;
  if (!bd.g) {
    if (Math.hypot(e.clientX - bd.x, e.clientY - bd.y) < 10) return;
    const g = document.createElement('div'); g.className = 'ghost'; g.innerHTML = pickCards().map(c => cardH(c, c.s === V.trumpSuit ? 'trf' : '')).join('');
    document.body.appendChild(g); bd.g = g; bd.el.classList.add('lift');
  }
  bd.g.style.left = e.clientX + 'px'; bd.g.style.top = e.clientY + 'px';
  $('me').classList.toggle('drop', overHand(e));
});
function endBoard(e, cancel) {
  if (!bd) return; const d = bd; bd = null; try { d.el.releasePointerCapture(d.id); } catch (_) {}
  $('me').classList.remove('drop'); d.el.classList.remove('lift');
  if (d.g) { d.g.remove(); if (!cancel && canPick() && overHand(e)) { sel.length = 0; act({ t: 'plocka' }); } }
  else if (!cancel) { hint = 'Dra korten ner till din hand för att plocka upp dem.'; render(); }
}
document.addEventListener('pointerup', e => { if (bd && e.pointerId === bd.id) endBoard(e, false); });
document.addEventListener('pointercancel', e => { if (bd && e.pointerId === bd.id) endBoard(e, true); });

// tryck på bordet i fas 2: avmarkera allt (korten spelas genom att dras dit)
$('stage').addEventListener('click', e => {
  if (!V || V.phase !== 2 || !sel.length || e.target.closest('[data-a],.grp.pk')) return;
  sel.length = 0; render();
});

// plockhögen: tryck = dra, dra ut på bordet = chansa
let pd = null;
const PL = $('pile');
const canCh = () => V && V.phase === 1 && V.stage === 'play' && myTurn() && V.pile >= 2 && !V.chq;
const inRoom = e => { const r = $('felt').getBoundingClientRect(); return e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom; };
PL.addEventListener('pointerdown', e => { if (pd || e.button > 0) return; pd = { x: e.clientX, y: e.clientY, id: e.pointerId, g: null }; try { PL.setPointerCapture(e.pointerId); } catch (_) {} });
PL.addEventListener('pointermove', e => {
  if (!pd || e.pointerId !== pd.id) return;
  if (!pd.g) { if (Math.hypot(e.clientX - pd.x, e.clientY - pd.y) < 12 || !canCh()) return; const g = document.createElement('div'); g.className = 'ghost'; g.innerHTML = '<div class="card back"></div>'; document.body.appendChild(g); pd.g = g; }
  pd.g.style.left = e.clientX + 'px'; pd.g.style.top = e.clientY + 'px';
});
function endPile(e, cancel) {
  if (!pd) return; const d = pd; pd = null; try { PL.releasePointerCapture(d.id); } catch (_) {}
  if (d.g) { d.g.remove(); if (!cancel && canCh() && inRoom(e) && Math.hypot(e.clientX - d.x, e.clientY - d.y) > 40) act({ t: 'chansa' }); }
  else if (!cancel && V && V.phase === 1 && V.pile && myHand().length < 3) act({ t: 'draw' });
}
PL.addEventListener('pointerup', e => { if (pd && e.pointerId === pd.id) endPile(e, false); });
PL.addEventListener('pointercancel', e => { if (pd && e.pointerId === pd.id) endPile(e, true); });
PL.addEventListener('contextmenu', e => e.preventDefault());

document.addEventListener('keydown', e => {
  const c = e.target.closest && e.target.closest('#hand [data-k]');
  if (c && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); tap(c.dataset.k); }
  if (c && e.key === 's') { e.preventDefault(); spaTap(c.dataset.k); }
});

// ---------------------------------------------------------------- knappar
let sure = 0;
function doAct(a, el) {
  switch (a) {
    case 'create': {
      if (needName()) return;
      $('homeerr').textContent = 'Skapar rum…';
      fetch('/api/new').then(r => r.json()).then(d => { $('homeerr').textContent = ''; connect(d.code); }).catch(() => { $('homeerr').textContent = 'Kunde inte nå servern. Kontrollera internet.'; });
      return;
    }
    case 'join': {
      if (needName()) return;
      const code = $('code').value.trim().toUpperCase();
      if (!/^[A-Z]{5}$/.test(code)) { $('homeerr').textContent = 'Rumskoden har fem bokstäver.'; return; }
      return connect(code);
    }
    case 'local': if (!NAME) { NAME = 'Du'; } return connect('LOKAL');
    case 'leave':
      if (V && V.phase !== 'end' && ROOM && ROOM.code !== 'LOKAL' && !(V.out && V.out[me()]) && !sure) { sure = 1; el.textContent = 'Du blir Pöse. Tryck igen'; return; }
      sure = 0; send({ t: 'leave' }); $('menu').hidden = true; return goHome();
    case 'copy': {
      const link = $('link').textContent;
      if (navigator.share) { navigator.share({ title: 'Pöse', text: 'Spela Pöse med mig! Kod ' + ROOM.code, url: link }).catch(() => {}); return; }
      navigator.clipboard && navigator.clipboard.writeText(link).then(() => toast('Länken är kopierad.'), () => toast(link, 5000));
      return;
    }
    case 'addbot': return send({ t: 'addbot', level: 'svar' });
    case 'lvl': return send({ t: 'botlevel', i: +el.dataset.i });
    case 'rm': return send({ t: 'rmseat', i: +el.dataset.i });
    case 'start': case 'again': $('ov').hidden = true; return send({ t: 'start' });
    case 'tolobby': return send({ t: 'end' });
    case 'rules': $('rules').hidden = false; return;
    case 'close': $('rules').hidden = true; return;
    case 'log': $('logp').hidden = false; renderLog(); return;
    case 'closelog': $('logp').hidden = true; return;
    case 'menu':
      $('ngtext').textContent = V && V.phase !== 'end' ? 'Du håller på att starta ett nytt spel. Är du säker på att du vill göra detta? Det pågående partiet avslutas för alla.' : 'Du håller på att starta ett nytt spel. Är du säker på att du vill göra detta?';
      $('leavebtn').textContent = 'Lämna rummet'; sure = 0; $('menu').hidden = false; return;
    case 'newgame': $('menu').hidden = true; $('ov').hidden = true; sel.length = 0; return send({ t: 'restart' });
    case 'say': return sayMenu($('saymenu').hidden);
    case 'q': sayMenu(false); return send({ t: 'say', q: +el.dataset.q });
    case 'closemenu': $('menu').hidden = true; return;
    case 'endgame':
      if (!sure) { sure = 1; $('endbtn').textContent = 'Säker? Tryck igen'; return; }
      sure = 0; $('menu').hidden = true; return send({ t: 'end' });
    case 'spela': { const c = selCards()[0]; if (c && V.phase === 1 && V.stage === 'play' && myTurn()) { addPending(K(c)); sel.length = 0; act({ t: 'play', k: K(c) }); render(); } return; }
    case 'spa': { const c = selCards()[0]; if (c) spaTap(K(c)); return; }
    case 'vand': return act({ t: 'vand' });
    case 'lagg': { const cs = selCards(); if (validSel(cs)) { cs.forEach(x => addPending(K(x))); act({ t: 'lagg', ks: cs.map(K) }); sel.length = 0; render(); } return; }
    case 'plocka': sel.length = 0; return act({ t: 'plocka' });
    case 'chlagg': return act({ t: 'chval', v: 'lagg' });
    case 'chspa': return act({ t: 'chval', v: 'spa' });
  }
}
document.addEventListener('click', e => {
  // tryck utanför loggen eller reglerna stänger dem
  if (e.target.id === 'logp' || e.target.id === 'rules') { e.target.hidden = true; return; }
  const b = e.target.closest('[data-a]'); if (b) doAct(b.dataset.a, b);
});

// ---------------------------------------------------------------- jul: lätt snöfall
(() => {
  const cv = $('snow'); if (!cv || !document.body.classList.contains('jul') || RM.matches) return;
  const cx = cv.getContext('2d'); let W = 0, H2 = 0, fl = [], last = 0;
  const mk = top => { const z = Math.random(); return { x: Math.random() * W, y: top ? -5 : Math.random() * H2, r: .8 + z * 1.7, v: 14 + z * 26, a: .35 + z * .45, w: Math.random() * 6.3, s: .4 + Math.random() * .7 }; };
  const size = () => {
    const d = Math.min(2, devicePixelRatio || 1); W = innerWidth; H2 = innerHeight; cv.width = W * d; cv.height = H2 * d; cx.setTransform(d, 0, 0, d, 0, 0);
    const n = Math.round(Math.min(90, W * H2 / 6500)); while (fl.length < n) fl.push(mk(false)); fl.length = n;
  };
  const step = t => {
    requestAnimationFrame(step);
    if (t - last < 30) return;   // ungefär 30 bilder i sekunden räcker och sparar batteri
    const dt = Math.min(.1, (t - last) / 1000); last = t;
    cx.clearRect(0, 0, W, H2); cx.fillStyle = '#fff';
    for (let k = 0; k < fl.length; k++) {
      const f = fl[k]; f.w += f.s * dt; f.y += f.v * dt; f.x += Math.sin(f.w) * 9 * dt;
      if (f.y > H2 + 5) fl[k] = mk(true); else if (f.x < -5) f.x = W + 4; else if (f.x > W + 5) f.x = -4;
      cx.globalAlpha = f.a; cx.beginPath(); cx.arc(f.x, f.y, f.r, 0, 6.3); cx.fill();
    }
  };
  size(); addEventListener('resize', size); requestAnimationFrame(step);
})();

// ---------------------------------------------------------------- start
const hashCode = (location.hash || '').slice(1).toUpperCase();
if (/^[A-Z]{5}$/.test(hashCode)) {
  $('code').value = hashCode;
  if (NAME) connect(hashCode); else { show('home'); $('homeerr').textContent = 'Skriv ditt namn och tryck Gå med för att gå in i rum ' + hashCode + '.'; }
} else show('home');
