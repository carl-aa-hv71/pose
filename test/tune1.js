import { BOTS, play1P, P1, mcPlay2, v1 } from '../public/shared/bots.js';
import { tournament } from './sim.js';
const N = +(process.argv[2] || 300), variants = JSON.parse(process.argv[3]);
for (const [name, patch] of Object.entries(variants)) {
  const Q = { ...P1, ...patch };
  BOTS[name] = { play1: (g, i) => play1P(g, i, Q), spa: v1.spa, play2: (g, i) => mcPlay2(g, i, { budget: 3, maxIt: 30 }) };
  BOTS.base = { play1: v1.play1, spa: v1.spa, play2: (g, i) => mcPlay2(g, i, { budget: 3, maxIt: 30 }) };
  process.stdout.write(name + ' ' + JSON.stringify(patch) + '  ');
  tournament(4, N, name, 'base', 4242);
}
