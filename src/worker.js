// Pöse – Cloudflare Worker. Delar ut rumskoder, kopplar WebSockets till rätt rum
// och låter Cloudflare servera själva spelet (mappen public/).
export { Room } from './room.js';
import { WORDS } from './words.js';

const LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ'; // inga I/O/Q som är lätta att blanda ihop

function newCode() {
  const b = new Uint8Array(5); crypto.getRandomValues(b);
  return Array.from(b, x => LETTERS[x % LETTERS.length]).join('');
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/new') {
      // Ett slumpat ord som inte används av ett aktivt rum just nu. Rummet reserverar ordet en stund.
      const b = new Uint32Array(10); crypto.getRandomValues(b);
      let code = null;
      for (const x of b) {
        const w = WORDS[x % WORDS.length];
        const r = await env.ROOMS.get(env.ROOMS.idFromName(w)).fetch('https://rum/claim', { method: 'POST' });
        if (r.ok) { code = w; break; }
      }
      return new Response(JSON.stringify({ code: code || newCode() }), { headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
    }
    const m = url.pathname.match(/^\/ws\/([A-Z]{5})$/);
    if (m) {
      if (request.headers.get('Upgrade') !== 'websocket') return new Response('Förväntade WebSocket', { status: 426 });
      const stub = env.ROOMS.get(env.ROOMS.idFromName(m[1]));
      return stub.fetch(new Request(url.origin + '/ws?code=' + m[1], request));
    }
    return env.ASSETS.fetch(request);
  },
};
