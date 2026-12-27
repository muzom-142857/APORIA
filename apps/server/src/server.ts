import { web } from "./web.ts";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { Server, type Socket } from "socket.io";
import { quickCommand, command, roomSettings, sessionInput, code, id } from "@aporia/protocol";
import { playerView, DomainError } from "@aporia/game-engine";
import { RuleError } from "@aporia/sequence";
import { Rooms } from "./rooms.ts";
import { Store } from "./store.ts";
import { Fault, need, lobbyView, seatOf, type Active, type Guest } from "./types.ts";

interface Options {
  origin: string;
  secret: string;
  now?: () => number;
}
const month = 30 * 86400000;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");

function failure(err: unknown) {
  const known = err instanceof Fault || err instanceof RuleError || err instanceof DomainError;
  return {
    status: err instanceof Fault ? err.status : known ? 400 : 500,
    code: known ? (err instanceof Fault ? err.message : err.code) : "INTERNAL",
    safeMessage: known
      ? "요청을 처리할 수 없습니다. 현재 상태와 입력을 확인하세요."
      : "서버 처리에 실패했습니다.",
  };
}
async function json(req: IncomingMessage) {
  need(req.headers["content-type"]?.split(";")[0] === "application/json", "CONTENT_TYPE", 415);
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    need(size <= 16384, "BODY_LIMIT", 413);
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new Fault("INVALID_INPUT");
  }
}
function send(res: ServerResponse, status: number, value: unknown) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(value));
}
export async function createServerApp(store: Store, options: Options) {
  const origin = new URL(options.origin).origin;
  need(Buffer.byteLength(options.secret) >= 32, "COOKIE_SECRET");
  const now = options.now ?? Date.now;
  const rooms = new Rooms(store, now);
  const users = new Map<string, Set<Socket>>();
  const limits = new Map<string, { count: number; until: number }>();
  function limit(key: string, max: number) {
    let entry = limits.get(key);
    if (!entry || entry.until <= now()) {
      entry = { count: 0, until: now() + 60000 };
      limits.set(key, entry);
    }
    need(++entry.count <= max, "RATE_LIMIT", 429);
  }
  const sign = (s: string) => createHmac("sha256", options.secret).update(s).digest("base64url");
  async function auth(cookie: string | undefined) {
    const parts = /(?:^|;\s*)aporia=([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{43})(?:;|$)/.exec(
      cookie ?? "",
    );
    if (!parts || !timingSafeEqual(Buffer.from(sign(parts[1])), Buffer.from(parts[2]))) return null;
    return store.guest(hash(parts[1]), now());
  }
  async function handle(req: IncomingMessage, res: ServerResponse) {
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    const path = new URL(req.url ?? "/", "http://localhost").pathname;
    if (
      req.method === "GET" &&
      (path === "/" || path.startsWith("/assets/")) &&
      (await web(path, res))
    )
      return;
    if (path === "/health" && req.method === "GET") {
      await store.db.query("SELECT 1");
      send(res, 200, { ok: true });
      return;
    }
    limit("http:" + req.socket.remoteAddress, 180);
    need(!req.headers.origin || req.headers.origin === origin, "ORIGIN", 403);
    const guest = await auth(req.headers.cookie);
    if (path === "/api/session" && req.method === "POST") {
      const parsed = sessionInput.safeParse(await json(req));
      need(parsed.success, "INVALID_INPUT");
      if (guest) {
        send(res, 200, { name: guest.name });
        return;
      }
      limit("guest:" + req.socket.remoteAddress, 30);
      const token = randomBytes(32).toString("base64url");
      const g = { id: randomUUID(), expires: now() + month, name: parsed.data.name };
      await store.newGuest(g, hash(token));
      res.setHeader(
        "Set-Cookie",
        `aporia=${token}.${sign(token)}; Path=/; Max-Age=2592000; HttpOnly; SameSite=Lax${origin.startsWith("https:") ? "; Secure" : ""}`,
      );
      send(res, 201, { name: g.name });
      return;
    }
    need(guest, "UNAUTHENTICATED", 401);
    if (path === "/api/rooms" && req.method === "POST") {
      limit("create:" + guest.id, 12);
      const parsed = roomSettings.safeParse(await json(req));
      need(parsed.success, "INVALID_INPUT");
      const r = await rooms.create(guest, parsed.data);
      send(res, 201, lobbyView(r, guest.id));
      return;
    }
    const parts = path.split("/");
    if (
      req.method === "GET" &&
      parts.length === 4 &&
      parts[1] === "api" &&
      parts[2] === "rooms" &&
      code.safeParse(parts[3]).success
    ) {
      limit("lookup:" + guest.id, 40);
      send(res, 200, lobbyView(rooms.byCode(parts[3], guest.id).room, guest.id));
      return;
    }
    if (
      req.method === "GET" &&
      parts.length === 5 &&
      parts[1] === "api" &&
      parts[2] === "matches" &&
      parts[4] === "replay" &&
      id.safeParse(parts[3]).success
    ) {
      send(res, 200, await store.replay(parts[3], guest.id));
      return;
    }
    throw new Fault("NOT_FOUND", 404);
  }
  const http = createServer((req, res) => {
    void handle(req, res).catch((e) => {
      const f = failure(e);
      send(res, f.status, { code: f.code, safeMessage: f.safeMessage });
    });
  });
  const io = new Server(http, {
    maxHttpBufferSize: 16384,
    serveClient: false,
    transports: ["websocket"],
    allowRequest: (req, cb) => {
      try {
        limit("connect:" + req.socket.remoteAddress, 100);
        cb(null, req.headers.origin === origin);
      } catch {
        cb("RATE_LIMIT", false);
      }
    },
  });
  function snapshot(socket: Socket, g: Guest, a: Active, previous?: Active) {
    if (g.expires <= now()) {
      socket.disconnect(true);
      return;
    }
    const i = seatOf(a.room, g.id);
    if (i < 0) return;
    socket.emit("LOBBY_STATE", lobbyView(a.room, g.id));
    if (!a.match) return;
    const view = playerView(a.match, i);
    const common = {
      matchId: a.room.matchId,
      revision: a.match.revision,
      phaseToken: a.match.token,
    };
    socket.emit("STATE_PUBLIC", {
      ...view.public,
      ...common,
      roster: a.room.seats.map((s, seat) => ({
        seat,
        name: s?.name,
        kind: s?.difficulty ? "bot" : "human",
      })),
    });
    socket.emit("STATE_SELF", { ...view.self, ...common });
    if (previous?.room.matchId === a.room.matchId && previous?.match) {
      for (const event of view.public.events.slice(previous.match.events.length))
        socket.emit("MATCH_EVENT", { ...common, event });
    }
    if (view.public.result)
      socket.emit("MATCH_FINISHED", { ...common, result: view.public.result });
  }
  rooms.quickNotify = (id, state) => {
    for (const socket of users.get(id) ?? []) socket.emit("QUICK_STATE", state);
  };
  rooms.notify = (a, previous) => {
    for (const seat of previous?.room.seats ?? []) {
      if (seat?.session && seatOf(a.room, seat.session) < 0)
        for (const socket of users.get(seat.session) ?? [])
          socket.emit("LOBBY_LEFT", { roomId: a.room.id });
    }
    for (const s of a.room.seats)
      if (s?.session)
        for (const socket of users.get(s.session) ?? [])
          snapshot(socket, socket.data.guest, a, previous);
  };
  io.use(async (socket, next) => {
    try {
      const g = await auth(socket.request.headers.cookie);
      need(g);
      socket.data.guest = g;
      next();
    } catch {
      next(new Error("UNAUTHENTICATED"));
    }
  });
  let closing = false;
  io.on("connection", (socket) => {
    const g: Guest = socket.data.guest;
    const existing = users.get(g.id) ?? new Set<Socket>();
    users.set(g.id, existing);
    existing.add(socket);
    void rooms
      .presence(g.id, true)
      .then(() => {
        for (const a of rooms.forGuest(g.id)) snapshot(socket, g, a);
      })
      .catch(() => socket.disconnect(true));
    const expiration = setInterval(() => {
      if (g.expires <= now()) socket.disconnect(true);
    }, 1000).unref();
    socket.on("disconnect", () => {
      clearInterval(expiration);
      existing.delete(socket);
      if (!existing.size) {
        users.delete(g.id);
        if (!closing) void rooms.presence(g.id, false).catch(() => {});
      }
    });
    socket.on("QUICK", async (raw, ack) => {
      try {
        limit("quick:" + g.id, 40);
        const parsed = quickCommand.safeParse(raw);
        need(parsed.success, "INVALID_INPUT");
        if (parsed.data.type === "JOIN") limit("queue:" + g.id, 8);
        await rooms.quick(g, parsed.data);
        if (typeof ack === "function") ack({ ok: true });
      } catch (e) {
        if (typeof ack === "function") ack({ ok: false, code: failure(e).code });
      }
    });
    socket.on("COMMAND", async (raw, callback) => {
      const at = now();
      let requestId: string | undefined;
      const reply = (event: string, data: unknown) => {
        socket.emit(event, data);
        if (typeof callback === "function") callback({ ok: event === "ACK", ...(data as object) });
      };
      try {
        need(g.expires > at, "UNAUTHENTICATED", 401);
        limit("cmd:" + g.id, 240);
        const parsed = command.safeParse(raw);
        need(parsed.success, "INVALID_INPUT");
        const input = parsed.data;
        requestId = input.requestId;
        if (input.type === "JOIN_ROOM") limit("join:" + g.id, 40);
        if (input.type === "PREVIEW_RULE") limit("preview:" + g.id, 20);
        const result = await rooms.dispatch(g, input, at);
        if (input.type === "RESYNC")
          for (const a of rooms.forGuest(g.id))
            if (a.room.matchId === input.matchId) snapshot(socket, g, a);
        reply("ACK", result);
      } catch (error) {
        const f = failure(error);
        reply("REJECT", { requestId, code: f.code, safeMessage: f.safeMessage });
      }
    });
  });
  await store.migrate();
  await store.prune(now());
  await rooms.recover();
  const retention = setInterval(() => {
    void rooms.maintain().catch(() => console.error("보존 기간 정리 실패"));
  }, 3600000).unref();
  const sweep = setInterval(() => {
    for (const [key, v] of limits) if (v.until <= now()) limits.delete(key);
  }, 60000).unref();
  return {
    http,
    io,
    rooms,
    listen(port = 3000, host = "127.0.0.1") {
      return new Promise<number>((resolve, reject) => {
        http.once("error", reject);
        http.listen(port, host, () => {
          http.off("error", reject);
          const addr = http.address();
          if (addr && typeof addr === "object") resolve(addr.port);
        });
      });
    },
    async close() {
      closing = true;
      clearInterval(retention);
      clearInterval(sweep);
      await io.close();
      await rooms.close();
    },
  };
}
