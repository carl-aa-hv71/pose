// Ett rum = en Durable Object. Håller WebSocket-anslutningarna och låter RoomCore sköta spelet.
import { DurableObject } from 'cloudflare:workers';
import { RoomCore } from '../public/shared/roomcore.js';

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sockets = new Map();
    this.nextId = 1;
    this.core = null;
    this.reserved = 0;
  }

  ensureCore(code) {
    if (this.core) return this.core;
    this.core = new RoomCore(code, {
      after: (ms, fn) => setTimeout(fn, ms),
      cancel: h => clearTimeout(h),
      now: () => Date.now(),
      send: (cid, obj) => {
        const ws = this.sockets.get(cid);
        if (!ws) return;
        try { ws.send(JSON.stringify(obj)); } catch (_) { /* stängd */ }
      },
    });
    return this.core;
  }

  async fetch(request) {
    if (new URL(request.url).pathname === '/claim') {
      // Ledigt om ingen är ansluten och ingen annan precis har fått ordet. Gammalt läge rensas.
      if (this.sockets.size || Date.now() < this.reserved) return new Response('upptaget', { status: 409 });
      if (this.core) { try { this.core.destroy(); } catch (_) {} this.core = null; }
      this.reserved = Date.now() + 60000;
      return new Response('ok');
    }
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Förväntade WebSocket', { status: 426 });
    const code = new URL(request.url).searchParams.get('code') || 'RUM';
    const core = this.ensureCore(code);
    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    server.accept();
    const id = this.nextId++;
    this.sockets.set(id, server);
    this.reserved = 0;
    server.addEventListener('message', ev => {
      if (typeof ev.data !== 'string' || ev.data.length > 4000) return;
      let m; try { m = JSON.parse(ev.data); } catch (_) { return; }
      if (m && m.t === 'ping') { try { server.send('{"t":"pong"}'); } catch (_) {} return; }
      try { core.msg(id, m); } catch (e) { console.error('msg', e && e.stack || e); }
    });
    const gone = () => {
      if (!this.sockets.has(id)) return;
      this.sockets.delete(id);
      try { core.close(id); } catch (e) { console.error('close', e); }
    };
    server.addEventListener('close', gone);
    server.addEventListener('error', gone);
    return new Response(null, { status: 101, webSocket: client });
  }
}
