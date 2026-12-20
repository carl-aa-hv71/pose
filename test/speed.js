import { Game } from '../public/shared/engine.js';
import { BOTS, mcPlay2 } from '../public/shared/bots.js';
import { makeClock, rng } from './vclock.js';
const stats = [], times = [];
BOTS.vs = { play1: BOTS.v1.play1, spa: BOTS.v1.spa, play2: (g, i) => { const t = performance.now(); const r = mcPlay2(g, i, { stats }); times.push(performance.now() - t); return r; } };
for (let k = 0; k < 20; k++) {
  const clk = makeClock();
  const g = new Game(['vs','v1','vs','v1'].map((b, i) => ({ name: 'P' + i, bot: b })), { after: clk.after, cancel: clk.cancel, now: clk.now, rng: rng(k + 5), bots: BOTS });
  while (g.S.phase !== 'end' && clk.step());
}
times.sort((a, b) => a - b); stats.sort((a, b) => a - b);
console.log('beslut', times.length, 'median ms', times[times.length >> 1].toFixed(2), 'max', times[times.length - 1].toFixed(1), 'iterationer median', stats[stats.length >> 1]);
