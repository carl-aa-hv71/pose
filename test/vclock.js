// Virtuell klocka: kör timers i tidsordning utan att vänta på riktigt.
export function makeClock() {
  let t = 0, id = 0;
  const q = new Map();
  return {
    now: () => t,
    after(ms, fn) { const h = ++id; q.set(h, { at: t + ms, fn, h }); return h; },
    cancel(h) { q.delete(h); },
    step() {
      if (!q.size) return false;
      let best = null;
      for (const e of q.values()) if (!best || e.at < best.at || (e.at === best.at && e.h < best.h)) best = e;
      q.delete(best.h); t = Math.max(t, best.at); best.fn(); return true;
    },
    size: () => q.size,
  };
}
export function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
