// Turnering: kör många partier med bara bottar och räknar vem som blir Pöse.
import { Game } from '../public/shared/engine.js';
import { BOTS } from '../public/shared/bots.js';
import { makeClock, rng } from './vclock.js';

export function playOne(types, seed) {
  const clk = makeClock(), R = rng(seed);
  const g = new Game(types.map((b, i) => ({ name: 'P' + i, bot: b })), { after: clk.after, cancel: clk.cancel, now: clk.now, rng: R, bots: BOTS });
  let steps = 0;
  while (g.S.phase !== 'end' && clk.step()) { if (++steps > 200000) throw new Error('stuck ' + g.S.phase + ' ' + g.S.log.slice(-5).join(' | ')); }
  if (g.S.phase !== 'end') throw new Error('no end: ' + g.S.phase + ' ' + g.S.log.slice(-6).join(' | '));
  g.destroy();
  return { loser: g.S.loser, time: clk.now(), gone: g.S.gone };
}

function tournament(n, games, A, B, seed0 = 1) {
  const lose = { [A]: 0, [B]: 0 }, seats = { [A]: 0, [B]: 0 };
  let errs = 0, tsum = 0;
  for (let k = 0; k < games; k++) {
    // varannan plats A/B, och rotera så att båda sorter får alla platser
    const types = Array.from({ length: n }, (_, j) => ((j + k) % 2 ? A : B));
    types.forEach(t => seats[t]++);
    try { const r = playOne(types, seed0 + k); lose[types[r.loser]]++; tsum += r.time; }
    catch (e) { errs++; if (errs < 3) console.log('ERR', e.message); }
  }
  const rate = t => (100 * lose[t] / seats[t] * n / games * games / n / 1).toFixed(1);
  const per = t => (100 * lose[t] / seats[t]).toFixed(1);   // chans att bli Pöse per plats
  console.log(`${n} sp, ${games} partier: ${A} ${per(A)}%  ${B} ${per(B)}%  (jämnt ${(100 / n).toFixed(1)}%)  fel ${errs}  snitt ${(tsum / games / 60000).toFixed(1)} min`);
  return { lose, errs };
}

export { tournament };
if (import.meta.url === `file://${process.argv[1]}`) {
  const N = +(process.argv[2] || 200), A = process.argv[3] || 'v3', B = process.argv[4] || 'v1';
  const ns = (process.argv[5] || '3,4,5,6').split(',').map(Number);
  for (const n of ns) tournament(n, n >= 8 ? Math.max(100, N / 3 | 0) : N, A, B, 1000 * n);
}
