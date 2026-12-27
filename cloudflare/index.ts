import { DurableObject } from "cloudflare:workers";
import type { Queue } from "../apps/server/src/quick.ts";
import {
  quickCommand,
  command,
  roomSettings,
  sessionInput,
  code,
  id,
} from "../packages/protocol/src/index.ts";
import { playerView } from "../packages/game-engine/src/index.ts";
import { Rooms } from "../apps/server/src/rooms.ts";
import {
  Fault,
  need,
  lobbyView,
  seatOf,
  type Guest,
  type Active,
  type Room,
  type Receipt,
} from "../apps/server/src/types.ts";

interface Env {
  GAME: DurableObjectNamespace<Arena>;
  ASSETS: Fetcher;
}
export default {
  fetch(req: Request, env: Env) {
    const url = new URL(req.url);
    if (url.pathname === "/health" || /^\/(api|socket\.io)\//.test(url.pathname)) {
      const origin = req.headers.get("Origin");
      if ((origin || req.method !== "GET" || req.headers.has("Upgrade")) && origin !== url.origin)
        return new Response("Origin", { status: 403 });
      return env.GAME.getByName("friends-v1").fetch(req);
    }
    return env.ASSETS.fetch(req);
  },
};

class Storage {
  constructor(readonly state: DurableObjectState) {}
  get sql() {
    return this.state.storage.sql;
  }
  async load(): Promise<Active[]> {
    return this.sql
      .exec("SELECT data FROM rooms")
      .toArray()
      .map((row) => JSON.parse(String(row.data)));
  }
  async readQueue() {
    const row = this.sql.exec("SELECT data FROM matchmaking WHERE id=1").toArray()[0];
    return row ? (JSON.parse(String(row.data)) as Queue) : undefined;
  }
  async completed() {
    return Number(
      this.sql.exec("SELECT completed FROM matchmaking WHERE id=1").toArray()[0]?.completed ?? 0,
    );
  }
  async writeQueue(q: Queue, now: number, a?: Active) {
    this.state.storage.transactionSync(() => {
      this.sql.exec(
        "INSERT INTO matchmaking(id,data) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
        JSON.stringify(q),
      );
      if (a)
        this.sql.exec(
          "INSERT INTO rooms VALUES(?,?,?,?)",
          a.room.id,
          a.room.code,
          JSON.stringify(a),
          now,
        );
    });
  }
  async create(room: Room, now: number) {
    return (
      this.sql.exec(
        "INSERT OR IGNORE INTO rooms VALUES(?,?,?,?)",
        room.id,
        room.code,
        JSON.stringify({ room, match: null }),
        now,
      ).rowsWritten > 0
    );
  }
  async receipt(scope: string, session: string, request: string) {
    const row = this.sql
      .exec(
        "SELECT data FROM receipts WHERE scope=? AND guest=? AND request=?",
        scope,
        session,
        request,
      )
      .toArray()[0];
    return row ? (JSON.parse(String(row.data)) as Receipt) : undefined;
  }
  async save(before: Active, next: Active, now: number, receipt?: Receipt) {
    this.state.storage.transactionSync(() => {
      const r = next.room;
      this.sql.exec(
        "UPDATE rooms SET data=?,updated=? WHERE id=?",
        JSON.stringify(next),
        now,
        r.id,
      );
      if (
        r.quick === "human" &&
        next.match?.result &&
        !before.match?.result &&
        next.match.result.reason !== "survivor"
      )
        this.sql.exec("UPDATE matchmaking SET completed=completed+1 WHERE id=1");
      if (next.match?.result && !before.match?.result)
        this.sql.exec("INSERT INTO archive VALUES(?,?,?)", r.matchId, JSON.stringify(next), now);
      if (receipt)
        this.sql.exec(
          "INSERT INTO receipts VALUES(?,?,?,?,?)",
          receipt.scope,
          receipt.session,
          receipt.request,
          JSON.stringify(receipt),
          now,
        );
    });
  }
  async prune(now: number) {
    const cutoff = now - 30 * 86400000;
    for (const table of ["receipts", "archive", "guests"])
      this.sql.exec("DELETE FROM " + table + " WHERE updated < ?", cutoff);
    return this.sql
      .exec("DELETE FROM rooms WHERE updated < ? RETURNING id", cutoff)
      .toArray()
      .map((row) => String(row.id));
  }
}
function send(ws: WebSocket, event: string, value: unknown) {
  if (ws.readyState === 1) ws.send("42" + JSON.stringify([event, value]));
}
function snapshot(ws: WebSocket, g: Guest, a: Active) {
  const i = seatOf(a.room, g.id);
  if (i < 0 || g.expires <= Date.now()) return;
  send(ws, "LOBBY_STATE", lobbyView(a.room, g.id));
  if (!a.match) return;
  const view = playerView(a.match, i);
  const wire = { matchId: a.room.matchId, revision: a.match.revision, phaseToken: a.match.token };
  send(ws, "STATE_PUBLIC", {
    ...view.public,
    ...wire,
    roster: a.room.seats.map((s, seat) => ({
      seat,
      name: s?.name,
      kind: s?.difficulty ? "bot" : "human",
    })),
  });
  send(ws, "STATE_SELF", { ...view.self, ...wire });
  if (view.public.result) send(ws, "MATCH_FINISHED", { ...wire, result: view.public.result });
}
function failure(e: unknown) {
  return {
    code: e instanceof Fault ? e.message : "INVALID_INPUT",
    safeMessage: "요청을 처리할 수 없습니다. 입력과 차례를 확인하세요.",
  };
}
export class Arena extends DurableObject<Env> {
  store: Storage;
  rooms: Rooms;
  deadlines = new Map<string, number>();
  limits = new Map<string, number>();
  cleanup = Date.now() + 86400000;
  heartbeat?: ReturnType<typeof setInterval>;
  startHeartbeat() {
    if (this.heartbeat) return;
    this.heartbeat = setInterval(() => {
      const sockets = this.ctx.getWebSockets();
      if (!sockets.length) {
        clearInterval(this.heartbeat);
        this.heartbeat = undefined;
        return;
      }
      for (const ws of sockets) {
        const guest = ws.deserializeAttachment() as Guest & { pong?: number };
        if (guest.expires <= Date.now() || Date.now() - (guest.pong ?? Date.now()) > 45000)
          ws.close(1008);
        else if (ws.readyState === 1) ws.send("2");
      }
    }, 25000);
  }
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.store = new Storage(ctx);
    this.rooms = new Rooms(this.store);
    this.store.sql.exec(`
      CREATE TABLE IF NOT EXISTS matchmaking(id INTEGER PRIMARY KEY,data TEXT,completed INTEGER DEFAULT 0);
      CREATE TABLE IF NOT EXISTS guests(token TEXT PRIMARY KEY,data TEXT,updated INTEGER);
      CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY,code TEXT UNIQUE,data TEXT,updated INTEGER);
      CREATE TABLE IF NOT EXISTS receipts(scope TEXT,guest TEXT,request TEXT,data TEXT,updated INTEGER,PRIMARY KEY(scope,guest,request));
      CREATE TABLE IF NOT EXISTS archive(id TEXT PRIMARY KEY,data TEXT,updated INTEGER);
    `);
    this.rooms.quickNotify = (id, s) => {
      for (const ws of ctx.getWebSockets()) {
        const g = ws.deserializeAttachment();
        if (g?.ready && g.expires > Date.now() && g.id === id) send(ws, "QUICK_STATE", s);
      }
    };
    this.rooms.notify = (a, previous) => {
      for (const ws of ctx.getWebSockets()) {
        const g = ws.deserializeAttachment() as (Guest & { ready: boolean }) | null;
        if (!g?.ready) continue;
        if (previous && seatOf(previous.room, g.id) >= 0 && seatOf(a.room, g.id) < 0)
          send(ws, "LOBBY_LEFT", { roomId: a.room.id });
        snapshot(ws, g, a);
      }
    };
    this.rooms.onDeadline = (key, due) => {
      if (this.deadlines.get(key) === (due ?? undefined)) return;
      if (due === null) this.deadlines.delete(key);
      else this.deadlines.set(key, due);
      this.arm();
    };
    ctx.blockConcurrencyWhile(async () => {
      const online = ctx
        .getWebSockets()
        .map((ws) => ws.deserializeAttachment())
        .filter((g) => g?.ready && g.expires > Date.now())
        .map((g) => g.id)
        .filter(Boolean);
      if (online.length) this.startHeartbeat();
      await this.rooms.resume(await this.store.load(), online);
      this.arm();
    });
  }
  arm() {
    this.ctx.waitUntil(
      this.ctx.storage.setAlarm(Math.min(this.cleanup, ...this.deadlines.values())),
    );
  }
  async alarm() {
    const now = Date.now();
    if (this.cleanup <= now) {
      await this.rooms.maintain();
      this.cleanup = now + 86400000;
    }
    for (const [key, due] of this.deadlines) if (due <= now) await this.rooms.wake(key);
    this.arm();
  }
  limit(key: string, max: number) {
    const slot = Math.floor(Date.now() / 60000);
    if (this.slot !== slot) {
      this.limits.clear();
      this.slot = slot;
    }
    const count = (this.limits.get(key) ?? 0) + 1;
    this.limits.set(key, count);
    need(count <= max, "RATE_LIMIT", 429);
  }
  slot = 0;
  async fetch(req: Request) {
    try {
      const path = new URL(req.url).pathname;
      if (path === "/health") return Response.json({ ok: true });
      this.limit(req.headers.get("CF-Connecting-IP") ?? "local", 180);
      const token = req.headers.get("Cookie")?.match(/(?:^|;\s*)aporia=([a-f0-9]{64})(?:;|$)/)?.[1];
      const row =
        token && this.store.sql.exec("SELECT data FROM guests WHERE token=?", token).toArray()[0];
      let guest: Guest | undefined = row ? JSON.parse(String(row.data)) : undefined;
      if (guest && guest.expires <= Date.now()) guest = undefined;
      const post = req.method === "POST";
      if (post) {
        need(req.headers.get("content-type")?.split(";")[0] === "application/json");
        need(Number(req.headers.get("content-length") ?? Infinity) <= 16384);
      }
      if (path === "/api/session" && post) {
        const { name } = sessionInput.parse(await req.json());
        if (guest) return Response.json({ name: guest.name });
        const key =
          crypto.randomUUID().replaceAll("-", "") + crypto.randomUUID().replaceAll("-", "");
        const g = { name, id: crypto.randomUUID(), expires: Date.now() + 2592000000 };
        this.store.sql.exec("INSERT INTO guests VALUES(?,?,?)", key, JSON.stringify(g), Date.now());
        return Response.json(
          { name },
          {
            status: 201,
            headers: {
              "Set-Cookie":
                "aporia=" + key + "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=2592000",
            },
          },
        );
      }
      need(guest, "UNAUTHENTICATED", 401);
      if (path === "/api/rooms" && post) {
        this.limit("rooms:" + guest.id, 12);
        const room = await this.rooms.create(guest, roomSettings.parse(await req.json()));
        return Response.json(lobbyView(room, guest.id), { status: 201 });
      }
      if (path.startsWith("/api/rooms/"))
        return Response.json(
          lobbyView(this.rooms.byCode(code.parse(path.slice(11)), guest.id).room, guest.id),
        );
      const replay = path.match(/^\/api\/matches\/([^/]+)\/replay$/);
      if (replay) {
        const matchId = id.parse(replay[1]);
        const data = this.store.sql
          .exec("SELECT data FROM archive WHERE id=?", matchId)
          .toArray()[0];
        need(data, "NOT_FOUND", 404);
        const a: Active = JSON.parse(String(data.data)),
          i = seatOf(a.room, guest.id);
        need(i >= 0 && a.match, "FORBIDDEN", 403);
        return Response.json({
          matchId,
          roster: a.room.seats.map((s, seat) => ({
            seat,
            name: s?.name,
            kind: s?.difficulty ? "bot" : "human",
          })),
          ...playerView(a.match, i).public,
        });
      }
      if (path === "/socket.io/" && req.headers.get("Upgrade") === "websocket") {
        const [client, ws] = Object.values(new WebSocketPair());
        this.ctx.acceptWebSocket(ws);
        this.startHeartbeat();
        ws.serializeAttachment({ ...guest, ready: false, pong: Date.now() });
        ws.send(
          "0" +
            JSON.stringify({
              sid: crypto.randomUUID(),
              upgrades: [],
              pingInterval: 25000,
              pingTimeout: 20000,
              maxPayload: 16384,
            }),
        );
        return new Response(null, { status: 101, webSocket: client });
      }
      throw new Fault("NOT_FOUND", 404);
    } catch (e) {
      return Response.json(failure(e), { status: e instanceof Fault ? e.status : 400 });
    }
  }
  async webSocketMessage(ws: WebSocket, msg: string | ArrayBuffer) {
    const g = ws.deserializeAttachment() as Guest & { ready: boolean };
    if (typeof msg !== "string" || msg.length > 16384 || g.expires <= Date.now())
      return ws.close(1008);
    if (msg === "40" && !g.ready) {
      ws.serializeAttachment({ ...g, ready: true });
      ws.send("40" + JSON.stringify({ sid: crypto.randomUUID() }));
      await this.rooms.presence(g.id, true);
      for (const a of this.rooms.forGuest(g.id)) snapshot(ws, g, a);
      return;
    }
    if (msg === "3") {
      ws.serializeAttachment({ ...g, pong: Date.now() });
      return;
    }
    if (msg === "41") return ws.close(1000);
    const packet = msg.match(/^42(\d*)(\[.*\])$/);
    if (!packet || !g.ready) return;
    const reply = (ok: boolean, data: object) => {
      send(ws, ok ? "ACK" : "REJECT", data);
      if (packet[1]) ws.send("43" + packet[1] + JSON.stringify([{ ok, ...data }]));
    };
    try {
      this.limit("cmd:" + g.id, 240);
      const [event, raw] = JSON.parse(packet[2]);
      if (event === "QUICK") {
        this.limit("quick:" + g.id, 40);
        const input = quickCommand.parse(raw);
        if (input.type === "JOIN") this.limit("queue:" + g.id, 8);
        await this.rooms.quick(g, input);
        reply(true, {});
        return;
      }
      need(event === "COMMAND");
      const input = command.parse(raw);
      if (input.type === "PREVIEW_RULE") this.limit("preview:" + g.id, 20);
      const ack = await this.rooms.dispatch(g, input);
      if (input.type === "RESYNC") for (const a of this.rooms.forGuest(g.id)) snapshot(ws, g, a);
      reply(true, ack);
    } catch (e) {
      reply(false, failure(e));
    }
  }
  async webSocketClose(ws: WebSocket) {
    const g = ws.deserializeAttachment() as Guest;
    if (
      !this.ctx
        .getWebSockets()
        .some(
          (other) =>
            other !== ws &&
            other.readyState === 1 &&
            other.deserializeAttachment()?.ready &&
            other.deserializeAttachment()?.id === g.id,
        )
    )
      await this.rooms.presence(g.id, false);
  }
}
