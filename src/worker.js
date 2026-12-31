const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status,
  headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
});
const code = () => crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
const now = () => Date.now();

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders(request) });
      if (url.pathname === "/api/health" && request.method === "GET") {
        return json({ ok: true, service: "AJ79 Doz", stage: "realtime-foundation", timestamp: now() }, 200, corsHeaders(request));
      }
      const id = env.DOZ_HUB.idFromName("global-matchmaking");
      return env.DOZ_HUB.get(id).fetch(request);
    }
    return env.ASSETS.fetch(request);
  }
};

function corsHeaders(request) {
  const origin = request.headers.get("Origin") || "*";
  return {
    "access-control-allow-origin": origin,
    "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
    "access-control-allow-headers": "content-type,authorization",
    "vary": "Origin"
  };
}

export class DozHub {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.queue = [];
    this.rooms = new Map();
    this.matches = new Map();
    this.ready = ctx.blockConcurrencyWhile(async () => {
      this.queue = (await ctx.storage.get("queue")) || [];
      this.rooms = new Map((await ctx.storage.get("rooms")) || []);
      this.matches = new Map((await ctx.storage.get("matches")) || []);
    });
  }

  async fetch(request) {
    await this.ready;
    const url = new URL(request.url);
    const cors = corsHeaders(request);
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });

    if (url.pathname === "/api/matchmaking/queue" && request.method === "POST") {
      const body = await this.body(request);
      if (!body || !validConfig(body.config)) return json({ error: "تنظیمات مسابقه معتبر نیست." }, 400, cors);
      const playerId = crypto.randomUUID();
      const entry = { playerId, config: body.config, joinedAt: now() };
      const opponentIndex = this.queue.findIndex(x => sameConfig(x.config, body.config));
      if (opponentIndex >= 0) {
        const opponent = this.queue.splice(opponentIndex, 1)[0];
        const room = this.makeRoom(body.config, [
          { id: opponent.playerId, side: 0 },
          { id: playerId, side: 1 }
        ], "ranked");
        this.matches.set(opponent.playerId, { roomCode: room.code, side: 0 });
        this.matches.set(playerId, { roomCode: room.code, side: 1 });
        await this.persist();
        return json({ status: "matched", playerId, roomCode: room.code, side: 1 }, 200, cors);
      }
      this.queue.push(entry);
      await this.persist();
      return json({ status: "queued", playerId, position: this.queue.length }, 200, cors);
    }

    if (url.pathname === "/api/matchmaking/queue" && request.method === "GET") {
      const playerId = url.searchParams.get("playerId");
      const matched = this.matches.get(playerId);
      if (matched) return json({ status: "matched", ...matched }, 200, cors);
      const index = this.queue.findIndex(x => x.playerId === playerId);
      if (index < 0) return json({ status: "not_queued" }, 200, cors);
      return json({ status: "queued", position: index + 1, waitingSeconds: Math.floor((now() - this.queue[index].joinedAt) / 1000) }, 200, cors);
    }

    if (url.pathname === "/api/matchmaking/queue" && request.method === "DELETE") {
      const playerId = url.searchParams.get("playerId");
      this.queue = this.queue.filter(x => x.playerId !== playerId);
      await this.persist();
      return json({ status: "cancelled" }, 200, cors);
    }

    if (url.pathname === "/api/rooms" && request.method === "POST") {
      const body = await this.body(request);
      if (!body || !validConfig(body.config)) return json({ error: "تنظیمات اتاق معتبر نیست." }, 400, cors);
      const playerId = crypto.randomUUID();
      const room = this.makeRoom(body.config, [{ id: playerId, side: 0 }], "private");
      await this.persist();
      return json({ status: "created", roomCode: room.code, playerId, side: 0, room: publicRoom(room) }, 201, cors);
    }

    const join = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})\/join$/);
    if (join && request.method === "POST") {
      const room = this.rooms.get(join[1]);
      if (!room) return json({ error: "اتاق پیدا نشد." }, 404, cors);
      if (room.players.length >= 2 || room.status !== "waiting") return json({ error: "این اتاق ظرفیت ندارد." }, 409, cors);
      const playerId = crypto.randomUUID();
      room.players.push({ id: playerId, side: 1 });
      room.status = "ready";
      room.updatedAt = now();
      await this.persist();
      this.broadcast(room.code, { type: "room_ready", room: publicRoom(room) });
      return json({ status: "joined", roomCode: room.code, playerId, side: 1, room: publicRoom(room) }, 200, cors);
    }

    const state = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})$/);
    if (state && request.method === "GET") {
      const room = this.rooms.get(state[1]);
      return room ? json({ room: publicRoom(room) }, 200, cors) : json({ error: "اتاق پیدا نشد." }, 404, cors);
    }

    const ws = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})\/ws$/);
    if (ws && request.headers.get("Upgrade") === "websocket") {
      const room = this.rooms.get(ws[1]);
      const playerId = url.searchParams.get("playerId");
      const player = room?.players.find(p => p.id === playerId);
      if (!room || !player) return json({ error: "اتاق یا بازیکن معتبر نیست." }, 403, cors);
      const pair = new WebSocketPair();
      const client = pair[0], server = pair[1];
      server.serializeAttachment({ roomCode: room.code, playerId, side: player.side });
      this.ctx.acceptWebSocket(server, [room.code, playerId]);
      server.send(JSON.stringify({ type: "connected", room: publicRoom(room), side: player.side }));
      this.broadcast(room.code, { type: "player_connected", side: player.side }, server);
      return new Response(null, { status: 101, webSocket: client });
    }

    return json({ error: "مسیر API پیدا نشد." }, 404, cors);
  }

  async webSocketMessage(socket, message) {
    const meta = socket.deserializeAttachment();
    if (!meta) return socket.close(1008, "invalid session");
    let data;
    try { data = JSON.parse(message); } catch { return socket.send(JSON.stringify({ type: "error", message: "پیام نامعتبر است." })); }
    const room = this.rooms.get(meta.roomCode);
    if (!room || !room.players.some(p => p.id === meta.playerId)) return socket.close(1008, "room not found");
    if (data.type === "ping") return socket.send(JSON.stringify({ type: "pong", at: now() }));
    if (data.type !== "game_action") return socket.send(JSON.stringify({ type: "error", message: "نوع پیام پشتیبانی نمی‌شود." }));
    if (!data.action || typeof data.action !== "object" || JSON.stringify(data).length > 4000) {
      return socket.send(JSON.stringify({ type: "error", message: "حرکت نامعتبر است." }));
    }
    // This transport layer deliberately does not award scores or accept client-declared wins.
    // Full board-rule validation is added before enabling ranked matches.
    this.broadcast(meta.roomCode, { type: "opponent_action", from: meta.playerId, action: data.action }, socket);
  }

  webSocketClose(socket) {
    const meta = socket.deserializeAttachment();
    if (meta) this.broadcast(meta.roomCode, { type: "player_disconnected", playerId: meta.playerId });
  }

  webSocketError(socket) { this.webSocketClose(socket); }

  body(request) { return request.json().catch(() => null); }

  makeRoom(config, players, kind) {
    let roomCode;
    do { roomCode = code(); } while (this.rooms.has(roomCode));
    const room = { code: roomCode, config, players, kind, status: players.length === 2 ? "ready" : "waiting", createdAt: now(), updatedAt: now() };
    this.rooms.set(roomCode, room);
    return room;
  }

  async persist() {
    await this.ctx.storage.put("queue", this.queue);
    await this.ctx.storage.put("rooms", [...this.rooms.entries()]);
    await this.ctx.storage.put("matches", [...this.matches.entries()]);
  }

  broadcast(roomCode, payload, except) {
    for (const socket of this.ctx.getWebSockets(roomCode)) {
      if (socket !== except && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
    }
  }
}

function validConfig(c) {
  return !!c && [9, 17].includes(Number(c.size)) &&
    ["simple", "classic", "advanced"].includes(c.mode) &&
    [3, 5, 7].includes(Number(c.rounds)) &&
    [0, 60, 120, 180].includes(Number(c.time));
}
function sameConfig(a, b) {
  return Number(a.size) === Number(b.size) && a.mode === b.mode &&
    Number(a.rounds) === Number(b.rounds) && Number(a.time) === Number(b.time);
}
function publicRoom(room) {
  return { code: room.code, config: room.config, kind: room.kind, status: room.status,
    players: room.players.map(p => ({ side: p.side })), createdAt: room.createdAt };
}
