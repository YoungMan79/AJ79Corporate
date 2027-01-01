const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
});
const code = () => crypto.randomUUID().replace(/-/g, "").slice(0, 6).toUpperCase();
const now = () => Date.now();
const enc = new TextEncoder();
const b64 = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) {
      if (request.method === "OPTIONS") return new Response(null, { headers: corsHeaders(request) });
      const id = env.DOZ_HUB.idFromName("global-matchmaking");
      const hub = env.DOZ_HUB.get(id);
      if (url.pathname === "/api/health" && request.method === "GET") {
        try {
          const probe = await hub.fetch(new Request(new URL("/api/internal/health", request.url), { headers: request.headers }));
          const details = await probe.json();
          return json({ ok: probe.ok, service: "AJ79 Doz", worker: "ready", durableObject: details, timestamp: now() }, probe.ok ? 200 : 503, corsHeaders(request));
        } catch (error) {
          console.error("AJ79 health probe failed", error);
          return json({ ok: false, service: "AJ79 Doz", worker: "ready", durableObject: "unavailable", timestamp: now() }, 503, corsHeaders(request));
        }
      }
      try {
        return await hub.fetch(request);
      } catch (error) {
        console.error("AJ79 API request failed", url.pathname, error);
        return json({ error: "سرویس حساب موقتاً پاسخ‌گو نیست. چند لحظه دیگر دوباره تلاش کن.", code: "DOZ_HUB_UNAVAILABLE" }, 503, corsHeaders(request));
      }
    }
    return env.ASSETS.fetch(request);
  }
};

function corsHeaders(request) {
  const origin = request.headers.get("Origin") || "*";
  return { "access-control-allow-origin": origin, "access-control-allow-methods": "GET,POST,DELETE,OPTIONS",
    "access-control-allow-headers": "content-type,authorization", "vary": "Origin" };
}

export class DozHub {
  constructor(ctx, env) {
    this.ctx = ctx; this.env = env;
    this.queue = []; this.rooms = new Map(); this.matches = new Map();
    this.accounts = new Map(); this.usernames = new Map(); this.sessions = new Map(); this.wsTickets = new Map();
    this.ready = ctx.blockConcurrencyWhile(async () => {
      this.queue = (await ctx.storage.get("queue")) || [];
      this.rooms = new Map((await ctx.storage.get("rooms")) || []);
      this.matches = new Map((await ctx.storage.get("matches")) || []);
      this.accounts = new Map((await ctx.storage.get("accounts")) || []);
      this.usernames = new Map((await ctx.storage.get("usernames")) || []);
      this.sessions = new Map((await ctx.storage.get("sessions")) || []); this.wsTickets = new Map((await ctx.storage.get("wsTickets")) || []);
    });
  }

  async fetch(request) {
    await this.ready;
    const url = new URL(request.url), cors = corsHeaders(request);
    if (request.method === "OPTIONS") return new Response(null, { headers: cors });
    const body = () => request.json().catch(() => null);

    if (url.pathname === "/api/internal/health" && request.method === "GET") {
      return json({ ok: true, ready: true, accounts: this.accounts.size, rooms: this.rooms.size, queuedPlayers: this.queue.length }, 200, cors);
    }

    if (url.pathname === "/api/auth/register" && request.method === "POST") {
      const startedAt = now();
      let phase = "read_request";
      const mark = (next) => {
        phase = next;
        console.log("AJ79 register phase", JSON.stringify({ phase, elapsedMs: now() - startedAt }));
      };
      try {
        const data = await body();
        mark("validate_input");
        const username = normalizeUsername(data?.username), password = data?.password;
        const profile = validateProfile(data);
        if (!validUsername(username) || !validPassword(password) || !profile.ok)
          return json({ error: profile.error || "نام کاربری باید ۳ تا ۲۰ حرف یا عدد انگلیسی و رمز عبور حداقل ۱۰ نویسه باشد." }, 400, cors);
        if (this.usernames.has(username)) return json({ error: "این نام کاربری قبلاً ثبت شده است." }, 409, cors);
        for (const existing of this.accounts.values()) {
          if (existing.email?.toLowerCase() === profile.email.toLowerCase()) return json({ error: "این ایمیل قبلاً ثبت شده است." }, 409, cors);
          if (existing.phone === profile.phone) return json({ error: "این شماره همراه قبلاً ثبت شده است." }, 409, cors);
        }
        const salt = crypto.getRandomValues(new Uint8Array(16));
        mark("password_hash_start");
        const hash = await passwordHash(password, salt);
        mark("password_hash_done");
        const id = crypto.randomUUID();
        const account = { id, username, ...profile.value, salt: b64(salt), passwordHash: b64(hash), createdAt: now(), sessionHash: null, sessionExpiresAt: 0 };
        this.accounts.set(id, account); this.usernames.set(username, id);
        mark("session_start");
        const token = await this.issueSession(account);
        mark("session_done");
        await this.persist();
        mark("storage_persist_done");
        console.log("AJ79 register completed", JSON.stringify({ elapsedMs: now() - startedAt }));
        return json({ status: "registered", account: publicAccount(account), token, expiresAt: account.sessionExpiresAt }, 201, cors);
      } catch (error) {
        console.error("AJ79 register failed", JSON.stringify({ phase, elapsedMs: now() - startedAt, message: String(error?.message || error), stack: String(error?.stack || "") }));
        return json({ error: "ثبت‌نام در مرحله «" + phase + "» با خطای سرور مواجه شد. لطفاً گزارش خطا بررسی شود.", code: "REGISTER_PHASE_FAILED", phase }, 500, cors);
      }
    }

    if (url.pathname === "/api/auth/login" && request.method === "POST") {
      const data = await body(), username = normalizeUsername(data?.username), password = data?.password;
      const id = this.usernames.get(username), account = id && this.accounts.get(id);
      if (!account || typeof password !== "string" || !await verifyPassword(password, account)) return json({ error: "نام کاربری یا رمز عبور اشتباه است." }, 401, cors);
      if (account.sessionHash && account.sessionExpiresAt > now()) return json({ error: "این حساب هم‌اکنون روی دستگاه دیگری فعال است. ابتدا از آن دستگاه خارج شو." }, 409, cors);
      const token = await this.issueSession(account);
      await this.persist();
      return json({ status: "logged_in", account: publicAccount(account), token, expiresAt: account.sessionExpiresAt }, 200, cors);
    }

    if (url.pathname === "/api/auth/me" && request.method === "GET") {
      const account = await this.authenticate(request);
      return account ? json({ authenticated: true, account: publicAccount(account) }, 200, cors) : json({ authenticated: false }, 401, cors);
    }

    if (url.pathname === "/api/auth/profile" && request.method === "POST") {
      const account = await this.authenticate(request);
      if (!account) return json({ error: "نشست معتبر نیست؛ دوباره وارد شو." }, 401, cors);
      const data = await body();
      const name = typeof data?.name === "string" ? data.name.trim() : "";
      const bio = typeof data?.bio === "string" ? data.bio.trim() : "";
      const avatar = typeof data?.avatar === "string" ? data.avatar : account.avatar;
      if (name.length < 2 || name.length > 40) return json({ error: "اسم باید بین ۲ تا ۴۰ نویسه باشد." }, 400, cors);
      if (bio.length > 240) return json({ error: "بیوگرافی حداکثر ۲۴۰ نویسه است." }, 400, cors);
      if (avatar.length > 280000 || (avatar.startsWith("data:") && !/^data:image[/](png|jpeg|webp);base64,/.test(avatar)))
        return json({ error: "تصویر باید PNG، JPG یا WebP و حداکثر ۲۰۰ کیلوبایت باشد." }, 400, cors);
      account.name = name; account.bio = bio; account.avatar = avatar;
      await this.persist();
      return json({ status: "updated", account: publicAccount(account) }, 200, cors);
    }

    if (url.pathname === "/api/auth/logout" && request.method === "POST") {
      const account = await this.authenticate(request);
      if (account) { account.sessionHash = null; account.sessionExpiresAt = 0; await this.persist(); }
      return json({ status: "logged_out" }, 200, cors);
    }

    if (url.pathname === "/api/matchmaking/queue" && request.method === "POST") {
      const account = await this.authenticate(request);
      if (!account) return json({ error: "برای ورود به صف ابتدا وارد حساب شو." }, 401, cors);
      const data = await body();
      if (!data || !validConfig(data.config)) return json({ error: "تنظیمات مسابقه معتبر نیست." }, 400, cors);
      if (this.queue.some(x => x.accountId === account.id)) return json({ error: "این حساب از قبل در صف جست‌وجو است." }, 409, cors);
      const playerId = crypto.randomUUID(), entry = { playerId, accountId: account.id, identity: publicPlayer(account), config: data.config, joinedAt: now() };
      const opponentIndex = this.queue.findIndex(x => sameConfig(x.config, data.config));
      if (opponentIndex >= 0) {
        const opponent = this.queue.splice(opponentIndex, 1)[0];
        const room = this.makeRoom(data.config, [{ id: opponent.playerId, accountId: opponent.accountId, identity: opponent.identity, side: 0 }, { id: playerId, accountId: account.id, identity: publicPlayer(account), side: 1 }], "ranked");
        this.matches.set(opponent.playerId, { roomCode: room.code, side: 0, accountId: opponent.accountId });
        this.matches.set(playerId, { roomCode: room.code, side: 1, accountId: account.id });
        await this.scheduleNextAlarm();
        await this.persist();
        return json({ status: "matched", playerId, roomCode: room.code, side: 1 }, 200, cors);
      }
      this.queue.push(entry); await this.persist();
      return json({ status: "queued", playerId, position: this.queue.length }, 200, cors);
    }

    if (url.pathname === "/api/matchmaking/queue" && request.method === "GET") {
      const account = await this.authenticate(request);
      if (!account) return json({ error: "نشست معتبر نیست." }, 401, cors);
      const playerId = url.searchParams.get("playerId"), queued = this.queue.find(x => x.playerId === playerId), matched = this.matches.get(playerId);
      if ((queued && queued.accountId !== account.id) || (matched && matched.accountId !== account.id)) return json({ error: "این شناسه متعلق به حساب تو نیست." }, 403, cors);
      if (matched) return json({ status: "matched", roomCode: matched.roomCode, side: matched.side }, 200, cors);
      const index = this.queue.findIndex(x => x.playerId === playerId);
      return index < 0 ? json({ status: "not_queued" }, 200, cors) :
        json({ status: "queued", position: index + 1, waitingSeconds: Math.floor((now() - this.queue[index].joinedAt) / 1000) }, 200, cors);
    }

    if (url.pathname === "/api/matchmaking/queue" && request.method === "DELETE") {
      const account = await this.authenticate(request);
      if (!account) return json({ error: "نشست معتبر نیست." }, 401, cors);
      const playerId = url.searchParams.get("playerId"), entry = this.queue.find(x => x.playerId === playerId);
      if (entry && entry.accountId !== account.id) return json({ error: "این شناسه متعلق به حساب تو نیست." }, 403, cors);
      this.queue = this.queue.filter(x => x.playerId !== playerId);
      await this.persist(); return json({ status: "cancelled" }, 200, cors);
    }

    if (url.pathname === "/api/rooms" && request.method === "POST") {
      const account = await this.authenticate(request);
      if (!account) return json({ error: "برای ساخت اتاق ابتدا وارد حساب شو." }, 401, cors);
      const data = await body();
      if (!data || !validConfig(data.config)) return json({ error: "تنظیمات اتاق معتبر نیست." }, 400, cors);
      const playerId = crypto.randomUUID(), room = this.makeRoom(data.config, [{ id: playerId, accountId: account.id, identity: publicPlayer(account), side: 0 }], "private");
      await this.persist();
      return json({ status: "created", roomCode: room.code, playerId, side: 0, room: publicRoom(room) }, 201, cors);
    }

    const join = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})\/join$/);
    if (join && request.method === "POST") {
      const account = await this.authenticate(request);
      if (!account) return json({ error: "برای ورود به اتاق ابتدا وارد حساب شو." }, 401, cors);
      const room = this.rooms.get(join[1]);
      if (!room) return json({ error: "اتاق پیدا نشد." }, 404, cors);
      if (room.players.some(p => p.accountId === account.id)) return json({ error: "این حساب از قبل عضو اتاق است." }, 409, cors);
      if (room.players.length >= 2 || room.status !== "waiting") return json({ error: "این اتاق ظرفیت ندارد." }, 409, cors);
      const playerId = crypto.randomUUID(); room.players.push({ id: playerId, accountId: account.id, identity: publicPlayer(account), side: 1 });
      room.status = "playing"; room.updatedAt = now();
      room.game.turnStartedAt = now();
      await this.scheduleNextAlarm();
      await this.persist();
      this.broadcast(room.code, { type: "room_ready", room: publicRoom(room) });
      return json({ status: "joined", roomCode: room.code, playerId, side: 1, room: publicRoom(room) }, 200, cors);
    }

    const state = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})$/);
    if (state && request.method === "GET") {
      const room = this.rooms.get(state[1]);
      return room ? json({ room: publicRoom(room) }, 200, cors) : json({ error: "اتاق پیدا نشد." }, 404, cors);
    }

    const ticketRoute = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})\/ticket$/);
    if (ticketRoute && request.method === "POST") {
      const account = await this.authenticate(request);
      if (!account) return json({ error: "نشست معتبر نیست." }, 401, cors);
      const data = await body(), room = this.rooms.get(ticketRoute[1]);
      const player = room?.players.find(p => p.accountId === account.id && p.id === data?.playerId);
      if (!room || !player) return json({ error: "بازیکن این اتاق متعلق به حساب تو نیست." }, 403, cors);
      const ticket = b64(crypto.getRandomValues(new Uint8Array(32))) + "." + crypto.randomUUID();
      this.wsTickets.set(await sha256(ticket), { accountId: account.id, sessionHash: account.sessionHash, roomCode: room.code, playerId: player.id, expiresAt: now() + 60_000 });
      await this.persist();
      return json({ ticket, expiresAt: now() + 60_000 }, 200, cors);
    }

    const ws = url.pathname.match(/^\/api\/rooms\/([A-Z0-9]{6})\/ws$/);
    if (ws && request.headers.get("Upgrade") === "websocket") {
      const room = this.rooms.get(ws[1]), ticket = url.searchParams.get("ticket");
      const ticketHash = ticket ? await sha256(ticket) : "", ticketData = this.wsTickets.get(ticketHash);
      if (ticketData) this.wsTickets.delete(ticketHash);
      const player = room?.players.find(p => p.id === ticketData?.playerId && p.accountId === ticketData?.accountId);
      if (!room || !player || ticketData.roomCode !== room.code || ticketData.expiresAt < now()) { await this.persist(); return json({ error: "مجوز اتصال معتبر نیست؛ دوباره تلاش کن." }, 403, cors); }
      await this.persist();
      const pair = new WebSocketPair(), client = pair[0], server = pair[1];
      server.serializeAttachment({ roomCode: room.code, playerId, accountId: ticketData.accountId, sessionHash: ticketData.sessionHash, side: player.side });
      this.ctx.acceptWebSocket(server, [room.code, playerId]);
      server.send(JSON.stringify({ type: "connected", room: publicRoom(room), side: player.side, game: publicGame(room) }));
      this.broadcast(room.code, { type: "player_connected", side: player.side }, server);
      return new Response(null, { status: 101, webSocket: client });
    }
    return json({ error: "مسیر API پیدا نشد." }, 404, cors);
  }

  async authenticate(request) {
    const header = request.headers.get("Authorization") || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token || token.length > 200) return null;
    const hash = await sha256(token);
    for (const account of this.accounts.values()) {
      if (account.sessionHash === hash && account.sessionExpiresAt > now()) return account;
    }
    return null;
  }

  async issueSession(account) {
    const token = b64(crypto.getRandomValues(new Uint8Array(32))) + "." + crypto.randomUUID();
    account.sessionHash = await sha256(token);
    account.sessionExpiresAt = now() + 30 * 24 * 60 * 60 * 1000;
    return token;
  }

  async webSocketMessage(socket, message) {
    const meta = socket.deserializeAttachment();
    if (!meta) return socket.close(1008, "invalid session");
    let data; try { data = JSON.parse(message); } catch { return socket.send(JSON.stringify({ type: "error", message: "پیام نامعتبر است." })); }
    const room = this.rooms.get(meta.roomCode), player = room?.players.find(p => p.id === meta.playerId);
    const account = this.accounts.get(meta.accountId);
    if (!room || !player) return socket.close(1008, "room not found");
    if (!account || account.sessionHash !== meta.sessionHash || account.sessionExpiresAt <= now()) return socket.close(1008, "account session expired");
    if (data.type === "ping") return socket.send(JSON.stringify({ type: "pong", at: now() }));
    if (data.type !== "game_action" || !data.action || typeof data.action !== "object" || JSON.stringify(data).length > 4000)
      return socket.send(JSON.stringify({ type: "error", message: "درخواست حرکت نامعتبر است." }));
    if (room.status !== "playing") return socket.send(JSON.stringify({ type: "error", message: "مسابقه هنوز شروع نشده یا پایان یافته است." }));
    const action = data.action, side = player.side;
    if (action.type === "resign") {
      room.status = "finished"; room.game.winner = 1 - side; room.game.finishedReason = "resignation";
      room.game.turnStartedAt = null; await this.ctx.storage.deleteAlarm(); await this.persist();
      this.broadcast(room.code, { type: "game_state", game: publicGame(room), finishedReason: "resignation" }); return;
    }
    if (room.config.time > 0 && room.game.turnStartedAt) {
      const elapsed = now() - room.game.turnStartedAt;
      room.game.clocks[side] = Math.max(0, room.game.clocks[side] - elapsed);
      if (room.game.clocks[side] <= 0) {
        room.status = "finished"; room.game.winner = 1 - side; room.game.finishedReason = "timeout";
        room.game.turnStartedAt = null; await this.ctx.storage.deleteAlarm(); await this.persist();
        this.broadcast(room.code, { type: "game_state", game: publicGame(room), finishedReason: "timeout" }); return;
      }
    }
    if (side !== room.game.turn) return socket.send(JSON.stringify({ type: "error", message: "اکنون نوبت تو نیست." }));
    const board = room.game.board, graph = makeGraph(room.config);
    if (room.game.phase === "placing") {
      if (action.type !== "place" || !Number.isInteger(action.index) || action.index < 0 || action.index >= board.length || board[action.index] !== null)
        return socket.send(JSON.stringify({ type: "error", message: "جای‌گذاری مهره معتبر نیست." }));
      board[action.index] = side; room.game.placed[side]++;
      if (room.game.placed[0] === 3 && room.game.placed[1] === 3) room.game.phase = "moving";
      else room.game.turn = 1 - side;
    } else {
      if (action.type !== "move" || !Number.isInteger(action.from) || !Number.isInteger(action.to) ||
          action.from < 0 || action.to < 0 || action.from >= board.length || action.to >= board.length ||
          board[action.from] !== side || board[action.to] !== null ||
          !graph.edges.some(edge => edge.includes(action.from) && edge.includes(action.to))) {
        return socket.send(JSON.stringify({ type: "error", message: "حرکت باید از مهره خودت به نقطه خالیِ متصل با خط باشد." }));
      }
      board[action.from] = null; board[action.to] = side;
    }
    room.game.moves++; room.updatedAt = now();
    const won = hasWinningLine(board, side, graph.points, room.config.mode);
    if (won) {
      room.game.score[side]++; room.game.lastWinner = side;
      const target = Math.floor(room.config.rounds / 2) + 1;
      if (room.game.score[side] >= target || room.game.round >= room.config.rounds) {
        room.status = "finished"; room.game.winner = side; room.game.finishedReason = "score";
      }
      else {
        room.game.round++; room.game.board = Array(board.length).fill(null); room.game.placed = [0,0];
        room.game.phase = "placing"; room.game.turn = room.game.round % 2 === 0 ? 1 : 0;
      }
    } else room.game.turn = 1 - side;
    room.game.turnStartedAt = room.status === "playing" ? now() : null;
    await this.scheduleNextAlarm();
    await this.persist();
    this.broadcast(room.code, { type: "game_state", game: publicGame(room), lastAction: { side, action }, roundWinner: won ? side : null });
  }

  async scheduleNextAlarm() {
    let earliest = Infinity;
    for (const room of this.rooms.values()) {
      if (room.status !== "playing" || room.config.time <= 0 || !room.game.turnStartedAt) continue;
      const deadline = room.game.turnStartedAt + room.game.clocks[room.game.turn];
      if (deadline < earliest) earliest = deadline;
    }
    if (earliest === Infinity) await this.ctx.storage.deleteAlarm();
    else await this.ctx.storage.setAlarm(Math.max(now() + 50, earliest));
  }

  async alarm() {
    await this.ready;
    const currentTime = now();
    for (const room of this.rooms.values()) {
      if (room.status !== "playing" || room.config.time <= 0 || !room.game.turnStartedAt) continue;
      const side = room.game.turn;
      const remaining = room.game.clocks[side] - (currentTime - room.game.turnStartedAt);
      if (remaining <= 0) {
        room.game.clocks[side] = 0;
        room.game.winner = 1 - side;
        room.game.finishedReason = "timeout";
        room.game.turnStartedAt = null;
        room.status = "finished";
        room.updatedAt = currentTime;
        this.broadcast(room.code, { type: "game_state", game: publicGame(room), finishedReason: "timeout" });
      }
    }
    await this.persist();
    await this.scheduleNextAlarm();
  }

  webSocketClose(socket) {
    const meta = socket.deserializeAttachment();
    if (meta) this.broadcast(meta.roomCode, { type: "player_disconnected", playerId: meta.playerId });
  }
  webSocketError(socket) { this.webSocketClose(socket); }
  async persist() {
    await this.ctx.storage.put("queue", this.queue);
    await this.ctx.storage.put("rooms", [...this.rooms.entries()]);
    await this.ctx.storage.put("matches", [...this.matches.entries()]);
    await this.ctx.storage.put("accounts", [...this.accounts.entries()]);
    await this.ctx.storage.put("usernames", [...this.usernames.entries()]);
    await this.ctx.storage.put("sessions", [...this.sessions.entries()]);
    await this.ctx.storage.put("wsTickets", [...this.wsTickets.entries()]);
  }
  makeRoom(config, players, kind) {
    let roomCode; do { roomCode = code(); } while (this.rooms.has(roomCode));
    const room = { code: roomCode, config, players, kind, status: players.length === 2 ? "playing" : "waiting",
      game: { round: 1, turn: 0, phase: "placing", board: Array(Number(config.size)).fill(null),
        placed: [0,0], score: [0,0], moves: 0, clocks: [Number(config.time) * 1000, Number(config.time) * 1000],
        turnStartedAt: players.length === 2 ? now() : null, winner: null, finishedReason: null }, createdAt: now(), updatedAt: now() };
    this.rooms.set(roomCode, room); return room;
  }
  broadcast(roomCode, payload, except) {
    for (const socket of this.ctx.getWebSockets(roomCode))
      if (socket !== except && socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
  }
}

function normalizeUsername(value) { return typeof value === "string" ? value.trim().toLowerCase() : ""; }
function validUsername(value) { return /^[a-z0-9]{3,20}$/.test(value); }
function validateProfile(data) {
  const name = typeof data?.name === "string" ? data.name.trim() : "";
  const email = typeof data?.email === "string" ? data.email.trim() : "";
  const phone = typeof data?.phone === "string" ? data.phone.replace(/[\s()-]/g, "") : "";
  const bio = typeof data?.bio === "string" ? data.bio.trim() : "";
  const avatar = typeof data?.avatar === "string" ? data.avatar : "avatar-1";
  if (name.length < 2 || name.length > 40) return { ok:false, error:"اسم باید بین ۲ تا ۴۰ نویسه باشد." };
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { ok:false, error:"ایمیل معتبر وارد کن." };
  if (!/^\+?[0-9]{8,15}$/.test(phone)) return { ok:false, error:"شماره همراه معتبر وارد کن." };
  if (bio.length > 240) return { ok:false, error:"بیوگرافی حداکثر ۲۴۰ نویسه است." };
  if (avatar.length > 280000 || (avatar.startsWith("data:") && !/^data:image\/(png|jpeg|webp);base64,/.test(avatar)))
    return { ok:false, error:"تصویر پروفایل باید PNG، JPG یا WebP و کمتر از ۲۰۰ کیلوبایت باشد." };
  return { ok:true, value:{ name, email, phone, bio, avatar } };
}
function validPassword(value) { return typeof value === "string" && value.length >= 10 && value.length <= 128; }
async function passwordHash(password, salt) {
  const key = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 310000, hash: "SHA-256" }, key, 256));
}
async function verifyPassword(password, account) {
  try {
    const actual = await passwordHash(password, unb64(account.salt)), expected = unb64(account.passwordHash);
    if (actual.length !== expected.length) return false;
    let diff = 0; for (let i=0;i<actual.length;i++) diff |= actual[i] ^ expected[i];
    return diff === 0;
  } catch { return false; }
}
async function sha256(value) { return b64(await crypto.subtle.digest("SHA-256", enc.encode(value))); }
function publicAccount(a) { return { id: a.id, username: a.username, name: a.name || "", email: a.email || "", phone: a.phone || "", bio: a.bio || "", avatar: a.avatar || "avatar-1", createdAt: a.createdAt }; }
function publicPlayer(a) { return { accountId: a.id, username: a.username, name: a.name || a.username, avatar: a.avatar || "avatar-1" }; }
function validConfig(c) {
  return !!c && [9,17].includes(Number(c.size)) && ["simple","classic","advanced"].includes(c.mode) &&
    [3,5,7].includes(Number(c.rounds)) && [0,60,120,180].includes(Number(c.time));
}
function sameConfig(a,b) {
  return Number(a.size)===Number(b.size) && a.mode===b.mode && Number(a.rounds)===Number(b.rounds) && Number(a.time)===Number(b.time);
}
function makeGraph(config) {
  const points = Number(config.size)===9
    ? [[0,0],[1,0],[2,0],[0,1],[1,1],[2,1],[0,2],[1,2],[2,2]]
    : [[0,0],[2,0],[4,0],[1,1],[2,1],[3,1],[0,2],[1,2],[2,2],[3,2],[4,2],[1,3],[2,3],[3,3],[0,4],[2,4],[4,4]];
  const edges=[];
  for(let i=0;i<points.length;i++) for(let j=i+1;j<points.length;j++) {
    const dx=Math.abs(points[i][0]-points[j][0]),dy=Math.abs(points[i][1]-points[j][1]);
    let allowed=(dx===0||dy===0);
    if(config.mode!=="simple"&&dx===dy&&dx>0) allowed=true;
    if(config.mode==="simple"&&dx>0&&dy>0) allowed=false;
    if(config.mode!=="advanced"&&dx>1&&dy>1) allowed=false;
    if(config.mode==="advanced"&&dx>2&&dy>2) allowed=false;
    if(!allowed) continue;
    const mx=(points[i][0]+points[j][0])/2,my=(points[i][1]+points[j][1])/2;
    const hasMiddle=points.some((p,k)=>k!==i&&k!==j&&p[0]===mx&&p[1]===my);
    if(hasMiddle) continue;
    if((dx===0||dy===0)&&Math.max(dx,dy)>2) continue;
    if(dx===dy&&dx>2) continue;
    edges.push([i,j]);
  }
  return {points,edges};
}
function hasWinningLine(board, side, points, mode) {
  const graph = makeGraph({ size: points.length, mode });
  const connected = new Set(graph.edges.map(([a,b])=>a+":"+b));
  const hasEdge = (a,b)=>connected.has(Math.min(a,b)+":"+Math.max(a,b));
  for(let a=0;a<points.length;a++) for(let b=a+1;b<points.length;b++) for(let c=b+1;c<points.length;c++) {
    if(board[a]!==side||board[b]!==side||board[c]!==side) continue;
    const p=points[a], q=points[b], r=points[c];
    const cross=(q[0]-p[0])*(r[1]-p[1])-(q[1]-p[1])*(r[0]-p[0]);
    if(cross!==0) continue;
    const dx=q[0]-p[0], dy=q[1]-p[1];
    const ordered=[a,b,c].sort((i,j)=>(points[i][0]-p[0])*dx+(points[i][1]-p[1])*dy-((points[j][0]-p[0])*dx+(points[j][1]-p[1])*dy));
    if(hasEdge(ordered[0],ordered[1])&&hasEdge(ordered[1],ordered[2])) return true;
  }
  return false;
}

function publicGame(room) {
  return { ...room.game, config: room.config, status: room.status };
}
function publicRoom(room) {
  return { code: room.code, config: room.config, players: room.players, kind: room.kind,
    status: room.status, game: publicGame(room), createdAt: room.createdAt, updatedAt: room.updatedAt };
}
