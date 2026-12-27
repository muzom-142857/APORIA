import { afterAll, beforeAll, it, expect } from "vitest";
import { randomBytes, randomUUID } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { io, type Socket } from "socket.io-client";
import type { PlayerView } from "@aporia/game-engine";
import { createServerApp } from "../src/server.ts";
import { Store, postgres, type Database } from "../src/store.ts";

const origin = "http://game.local",
  secret = randomBytes(32).toString("base64url");
let time = Date.now(),
  app: Awaited<ReturnType<typeof createServerApp>>,
  base: string,
  store: Store;
const clients: Socket[] = [];
async function open() {
  app = await createServerApp(store, { origin, secret, now: () => time });
  base = "http://127.0.0.1:" + (await app.listen(0));
}
beforeAll(async () => {
  let db: Database;
  if (process.env.TEST_DATABASE_URL) db = postgres(process.env.TEST_DATABASE_URL);
  else {
    const pg = new PGlite();
    db = {
      query: async (s, p) => (p ? pg.query(s, p) : (await pg.exec(s)).at(-1)!),
      transaction: (fn) => pg.transaction((tx) => fn(tx)),
      close: () => pg.close(),
    };
  }
  store = new Store(db);
  await open();
}, 30000);
afterAll(async () => {
  for (const c of clients) c.disconnect();
  await app?.close();
  await store?.db.close();
});
const post = (path: string, body: unknown, cookie?: string) =>
  fetch(base + path, {
    method: "POST",
    headers: { origin, "content-type": "application/json", cookie: cookie ?? "" },
    body: JSON.stringify(body),
  });
async function guest() {
  const response = await post("/api/session", { name: "게스트" });
  expect(response.status).toBe(201);
  const cookie = response.headers.get("set-cookie")!;
  expect(cookie).toMatch(/HttpOnly/);
  return cookie.split(";")[0];
}
async function connect(cookie: string) {
  const socket = io(base, {
    transports: ["websocket"],
    extraHeaders: { origin, cookie },
    autoConnect: false,
    reconnection: false,
    forceNew: true,
  });
  clients.push(socket);
  const state = {} as { public: PlayerView["public"]; self: PlayerView["self"] };
  socket.on("STATE_PUBLIC", (v) => {
    state.public = v;
  });
  socket.on("STATE_SELF", (v) => {
    state.self = v;
  });
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("connect_error", reject);
    socket.connect();
  });
  return { socket, state };
}
type Client = Awaited<ReturnType<typeof connect>>;
type Reply = {
  ok: boolean;
  requestId: string;
  revision: number;
  matchId: string;
  code: string;
  preview?: { vector: string[] };
};
function send(c: Client, body: object): Promise<Reply> {
  return c.socket.timeout(3000).emitWithAck("COMMAND", body);
}
function lobby(
  c: Client,
  roomId: string,
  type: string,
  payload: object = {},
  requestId = randomUUID(),
) {
  return send(c, { roomId, type, payload, requestId });
}
function game(
  c: Client,
  matchId: string,
  type: string,
  payload: object = {},
  phaseToken = c.state.public.token,
  requestId = randomUUID(),
) {
  return send(c, { matchId, type, payload, phaseToken, requestId });
}
async function start(count: number, bots: string[] = []) {
  const cookies = await Promise.all(Array.from({ length: count - bots.length }, guest));
  const people = await Promise.all(cookies.map(connect));
  const res = await post("/api/rooms", { maxPlayers: count, botConfig: bots }, cookies[0]);
  expect(res.status).toBe(201);
  const { roomId, joinCode } = await res.json();
  for (const c of people.slice(1))
    expect((await lobby(c, roomId, "JOIN_ROOM", { joinCode })).ok).toBe(true);
  for (const c of people)
    expect((await lobby(c, roomId, "SET_READY", { ready: true })).ok).toBe(true);
  const started = await lobby(people[0], roomId, "START_MATCH");
  expect(started.ok).toBe(true);
  await Promise.all(people.map((c) => expect.poll(() => c.state.self?.hand.length).toBe(20)));
  return { people, cookies, roomId, joinCode, match: started.matchId };
}
it("게스트 인증·방장 변경·좌석 이동·준비 초기화", async () => {
  expect((await post("/api/rooms", { maxPlayers: 3 })).status).toBe(401);
  const a = await guest(),
    b = await guest(),
    ca = await connect(a),
    cb = await connect(b);
  const room = await (await post("/api/rooms", { maxPlayers: 3 }, a)).json();
  expect((await lobby(cb, room.roomId, "JOIN_ROOM", { joinCode: room.joinCode })).ok).toBe(true);
  expect((await lobby(cb, room.roomId, "SET_BOT", { seat: 2, difficulty: "Hard" })).ok).toBe(false);
  expect((await lobby(cb, room.roomId, "MOVE_SEAT", { seat: 2 })).ok).toBe(true);
  expect((await lobby(ca, room.roomId, "TRANSFER_OWNER", { seat: 2 })).ok).toBe(true);
  expect((await lobby(cb, room.roomId, "SET_BOT", { seat: 1, difficulty: "Easy" })).ok).toBe(true);
  expect((await lobby(cb, room.roomId, "START_MATCH")).code).toBe("NOT_READY");
  expect((await lobby(ca, room.roomId, "LEAVE_ROOM")).ok).toBe(true);
  expect(
    (
      await fetch(base + "/api/rooms/" + room.joinCode, {
        headers: { cookie: b, origin: "https://different.local" },
      })
    ).status,
  ).toBe(403);
});
it("4인 소켓 권한 분리·동시 예측·영속 ACK·재시작·리플레이", async () => {
  const { people, cookies, match, roomId } = await start(4);
  const outsider = await guest();
  const replay = () =>
    fetch(base + "/api/matches/" + match + "/replay", { headers: { cookie: cookies[0] } });
  expect(
    (await fetch(base + "/api/matches/" + match + "/replay", { headers: { cookie: outsider } }))
      .status,
  ).toBe(404);
  expect(new Set(people.flatMap((c) => c.state.self.hand.map((card) => card.id))).size).toBe(80);
  const phase = people[0].state.public.token,
    req = randomUUID(),
    card = people[0].state.self.hand[0].id;
  const exchange = () => game(people[0], match, "EXCHANGE", { cardIds: [card] }, phase, req);
  const [ack, duplicate] = await Promise.all([exchange(), exchange()]);
  expect(ack.ok).toBe(true);
  expect(duplicate).toEqual(ack);
  expect((await game(people[0], match, "EXCHANGE", { cardIds: [] }, phase, req)).code).toBe(
    "REQUEST_CONFLICT",
  );
  for (const c of people) expect((await game(c, match, "FINISH_EXCHANGE")).ok).toBe(true);
  const sources = people.map((c) => "formula=" + c.state.self.hand[0].value);
  const pre = await game(people[0], match, "PREVIEW_RULE", { source: sources[0] });
  expect(pre.preview?.vector).toHaveLength(23);
  for (const [i, c] of people.entries())
    expect((await game(c, match, "LOCK_RULE", { source: sources[i] })).ok).toBe(true);
  const first = people[0].state.public.turn!,
    owner = people[first],
    opponents = people.filter((c) => c !== owner);
  const playCard = owner.state.self.hand[0];
  expect(
    (
      await send(owner, {
        requestId: randomUUID(),
        matchId: match,
        phaseToken: owner.state.public.token,
        type: "PLAY",
        payload: { cardId: playCard.id, score: 9 },
      })
    ).code,
  ).toBe("INVALID_INPUT");
  expect((await game(owner, match, "PLAY", { cardId: playCard.id })).ok).toBe(true);
  const token = owner.state.public.token;
  expect((await game(opponents[0], match, "PREDICT", { value: playCard.value }, token)).ok).toBe(
    true,
  );
  const publicReplay = await (await replay()).json();
  expect(publicReplay.seats.every((s: object) => !("rule" in s))).toBe(true);
  expect(JSON.stringify(publicReplay)).not.toContain(playCard.id);
  expect(JSON.stringify(publicReplay)).not.toContain('"predictions"');
  // Close the service without a player disconnect and reopen it on the same database.
  await app.close();
  await open();
  for (const [i, cookie] of cookies.entries()) people[i] = await connect(cookie);
  await Promise.all(
    people.map((c) => expect.poll(() => c.state.public?.phase).toBe("PREDICT_WINDOW")),
  );
  expect(await exchange()).toEqual(ack);
  expect(people[(first + 1) % 4].state.self.hand.some((c) => c.id === playCard.id)).toBe(false);
  const remaining = people.filter((c, i) => i !== first && !c.state.public.seats[i].submitted);
  expect(remaining.length).toBe(2);
  const answers = await Promise.all(
    remaining.map((c) => game(c, match, "PREDICT", { value: playCard.value }, token)),
  );
  expect(answers.every((a) => a.ok)).toBe(true);
  await expect.poll(() => people[0].state.public.phase).toBe("TURN_DECIDE");
  await Promise.all(
    people.map((c) =>
      expect.poll(() => c.state.public.seats.filter((s) => s.hits === 1)).toHaveLength(3),
    ),
  );
  time += 600000;
  const synced = await game(people[0], match, "RESYNC", { lastEventSeq: 0 });
  expect(synced.ok).toBe(true);
  expect(people[0].state.public.phase).toBe("FINISHED");
  const finished = await (await replay()).json();
  expect(finished.seats.map((s: { rule: { source: string } }) => s.rule.source)).toEqual(sources);
  expect((await lobby(people[0], roomId, "RETURN_LOBBY")).ok).toBe(true);
  expect((await (await replay()).json()).result).toEqual(finished.result);
}, 30000);
it("사람과 봇이 교환부터 경기 종료까지 진행", async () => {
  const {
    people: [c],
    match,
  } = await start(2, ["Easy"]);
  expect((await game(c, match, "FINISH_EXCHANGE")).ok).toBe(true);
  await expect.poll(() => c.state.public.phase, { timeout: 8000 }).toBe("RULE_BUILD");
  expect(
    (await game(c, match, "LOCK_RULE", { source: "formula=" + c.state.self.hand[0].value })).ok,
  ).toBe(true);
  await expect
    .poll(() => c.state.public.seats.every((s) => s.locked), { timeout: 8000 })
    .toBe(true);
  expect((await game(c, match, "RESIGN")).ok).toBe(true);
  expect(c.state.public.result?.winners).toEqual([1]);
}, 15000);
it("같은 세션의 두 탭과 마지막 연결의 60초 유예", async () => {
  const { people, cookies, match } = await start(3);
  const second = await connect(cookies[1]);
  await expect.poll(() => second.state.self?.id).toBe(1);
  people[1].socket.disconnect();
  await new Promise((r) => setTimeout(r, 30));
  time += 60001;
  expect((await game(people[0], match, "RESYNC", { lastEventSeq: 0 })).ok).toBe(true);
  expect(people[0].state.public.seats[1].status).toBe("active");
  second.socket.disconnect();
  await new Promise((r) => setTimeout(r, 40));
  time += 60001;
  expect((await game(people[0], match, "RESYNC", { lastEventSeq: 0 })).ok).toBe(true);
  expect(people[0].state.public.seats[1].status).toBe("eliminated");
});
it("저장 트랜잭션 실패 후 같은 요청으로 정확히 한 번 재시도", async () => {
  const {
    people: [c],
    match,
  } = await start(2);
  const initial = c.state.public.revision;
  const original = store.db.transaction.bind(store.db);
  let failOnce = true;
  store.db.transaction = (fn) =>
    original(async (tx) => {
      const value = await fn(tx);
      if (failOnce) {
        failOnce = false;
        throw new Error("test rollback");
      }
      return value;
    });
  try {
    const id = randomUUID(),
      card = c.state.self.hand[0].id,
      phase = c.state.public.token;
    const retry = () => game(c, match, "EXCHANGE", { cardIds: [card] }, phase, id);
    expect((await retry()).code).toBe("INTERNAL");
    expect(c.state.public.revision).toBe(initial);
    expect((await retry()).revision).toBe(initial + 1);
    expect(c.state.public.seats[0].exchanged).toBe(1);
    expect((await retry()).revision).toBe(initial + 1);
  } finally {
    store.db.transaction = original;
  }
});

it("public queue restores FIFO, rolls back failed starts and protects seats", async () => {
  const [ca, cb, cc] = await Promise.all([guest(), guest(), guest()]);
  const ta = randomUUID(),
    tb = randomUUID();
  const quick = (c: Client, type: string, ticket?: string, offer?: string) =>
    c.socket.timeout(3000).emitWithAck("QUICK", { type, ticket, offer });
  const first = await connect(ca);
  await Promise.all([quick(first, "JOIN", ta), quick(first, "JOIN", ta)]);
  expect((await app.rooms.quickStats()).requests).toBe(1);
  await app.close();
  await open();
  const [a, b, c] = await Promise.all([connect(ca), connect(cb), connect(cc)]);
  let offer = "",
    room = "",
    code = "",
    match = "";
  a.socket.on("QUICK_STATE", (s) => {
    offer = s.offer ?? "";
  });
  a.socket.on("LOBBY_STATE", (s) => {
    room = s.roomId;
    code = s.joinCode;
    match = s.matchId;
  });
  await quick(a, "SYNC");
  await quick(b, "JOIN", tb);
  await expect.poll(() => offer).toBeTruthy();
  await quick(a, "ACCEPT", ta, offer);
  time += 15000;
  await app.rooms.wake("quick");
  expect((await store.readQueue())?.entries.map((t) => t.ticket)).toEqual([ta]);
  const fresh = randomUUID();
  await quick(b, "JOIN", fresh);
  await expect.poll(() => offer).toBeTruthy();
  await quick(a, "ACCEPT", ta, offer);
  const write = store.writeQueue;
  store.writeQueue = async () => {
    throw new Error("queue transaction failed");
  };
  try {
    expect((await quick(b, "ACCEPT", fresh, offer)).ok).toBe(false);
  } finally {
    store.writeQueue = write;
  }
  expect((await app.rooms.quickStats()).started).toBe(0);
  await Promise.all([quick(b, "ACCEPT", fresh, offer), quick(b, "ACCEPT", fresh, offer)]);
  await expect.poll(() => match).toBeTruthy();
  expect((await app.rooms.quickStats()).started).toBe(1);
  expect(
    (await fetch(base + "/api/rooms/" + code, { headers: { cookie: cc, origin } })).status,
  ).toBe(404);
  expect((await lobby(c, room, "JOIN_ROOM", { joinCode: code })).ok).toBe(false);
  await quick(a, "JOIN", randomUUID());
  expect((await store.readQueue())?.entries).toHaveLength(0);
  await expect.poll(() => a.state.self?.hand.length).toBe(20);
  expect((await game(a, match, "FINISH_EXCHANGE")).ok).toBe(true);
  expect((await game(b, match, "FINISH_EXCHANGE")).ok).toBe(true);
  await expect.poll(() => a.state.public.phase).toBe("RULE_BUILD");
  const tc = randomUUID();
  await quick(c, "JOIN", tc);
  await quick(c, "AI", tc);
  expect((await app.rooms.quickStats()).aiRate).toBe(0);
  time += 15000;
  await quick(c, "AI", tc);
  await expect.poll(() => c.state.self?.hand.length).toBe(20);
  expect((await app.rooms.quickStats()).aiRate).toBe(0.25);
}, 15000);
it("rejects matchmaking during a private match and limits queue spam", async () => {
  const { people } = await start(2);
  const join = () =>
    people[0].socket.timeout(3000).emitWithAck("QUICK", { type: "JOIN", ticket: randomUUID() });
  for (let i = 0; i < 8; i++) expect((await join()).code).toBe("MATCH_STARTED");
  expect((await join()).code).toBe("RATE_LIMIT");
});
