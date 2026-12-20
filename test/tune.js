import { BOTS, v1, v2, W2 } from '../public/shared/bots.js';
import { tournament } from './sim.js';
const N = +(process.argv[2] || 300);
const variants = JSON.parse(process.argv[3]);
for (const [name, patch] of Object.entries(variants)) {
  const W = { ...W2, ...patch };
  BOTS[name] = { play1: v1.play1, spa: v1.spa, play2: (g, i) => v2.play2(g, i, W) };
  process.stdout.write(name + ' ' + JSON.stringify(patch) + '  ');
  tournament(4, N, name, 'v1', 777);
}
