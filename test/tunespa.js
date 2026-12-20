import { BOTS, v1, mcPlay2 } from '../public/shared/bots.js';
import { tournament } from './sim.js';
const mc = (g, i) => mcPlay2(g, i, { budget: 3, maxIt: 30 });
BOTS.base = { play1: v1.play1, spa: v1.spa, play2: mc };
BOTS.nospa = { play1: v1.play1, spa: () => null, play2: mc };
BOTS.morespa = { play1: v1.play1, spa: (g, i) => { const m = g.P(i).hand.filter(c => g.canSpa(c)); if (!m.length) return null; const mine = g.S.stage === 'won' && g.S.winner === i; const c = m.reduce((a, b) => b.r < a.r ? b : a); if (!mine && c.r > 9) return null; return g.rng() < 0.9 ? { card: c, mine } : null; }, play2: mc };
for (const n of ['nospa', 'morespa']) { process.stdout.write(n + '  '); tournament(4, 400, n, 'base', 5151); }
