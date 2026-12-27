import { createHash, randomInt, randomUUID } from "node:crypto";
import { deal } from "@aporia/game-engine/deal";
import { v02, v03, defaults, playerView, type Action } from "@aporia/game-engine";
import { decideIsolated } from "@aporia/bot/worker";
import { runIsolated } from "@aporia/sequence/worker";
import type { Input, LobbyInput, Settings, Ack } from "@aporia/protocol";
import type { Store } from "./store.ts";
import {
  need,
  Fault,
  seatOf,
  type Active,
  type Room,
  type Guest,
  type Seat,
  type Receipt,
} from "./types.ts";
import { action } from "./action-input.ts";
import { apply } from "@aporia/server/actions";
import { emptyQueue, advanceQueue, metrics, nextDeadline, view } from "./quick.ts";
import type { QuickState, QuickCommand } from "@aporia/protocol";
type RoomStore = Pick<
  Store,
  "readQueue" | "writeQueue" | "completed" | "load" | "create" | "save" | "receipt" | "prune"
>;

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const grace = 60000;
function human(g: Guest): Seat {
  return { session: g.id, name: g.name, difficulty: null, ready: false, disconnectAt: null };
}
function bot(d: NonNullable<Seat["difficulty"]>, i: number): Seat {
  return { session: null, name: `봇 ${i + 1}`, difficulty: d, ready: true, disconnectAt: null };
}
function newRoom(g: Guest, settings: Settings, seats: Room["seats"]): Room {
  return {
    id: randomUUID(),
    code: Array.from({ length: 8 }, () => alphabet[randomInt(alphabet.length)]).join(""),
    owner: g.id,
    revision: 0,
    matchId: null,
    settings,
    seats,
  };
}
function reset(r: Room) {
  for (const s of r.seats) if (s?.session) s.ready = false;
}
function lobby(next: Active, g: Guest, input: LobbyInput, now: number) {
  const r = next.room,
    i = seatOf(r, g.id);
  need(!r.quick, "FORBIDDEN", 403);
  if (input.type === "JOIN_ROOM") {
    need(input.payload.joinCode === r.code && r.owner, "NOT_FOUND", 404);
    if (i >= 0) return;
    const vacant = r.seats.indexOf(null);
    need(!r.matchId && vacant >= 0, "ROOM_FULL", 409);
    r.seats[vacant] = human(g);
    reset(r);
    return;
  }
  need(i >= 0, "FORBIDDEN", 403);
  if (input.type === "RETURN_LOBBY") {
    need(g.id === r.owner && next.match?.result);
    r.matchId = null;
    next.match = null;
    reset(r);
    return;
  }
  need(!r.matchId, "MATCH_STARTED", 409);
  switch (input.type) {
    case "LEAVE_ROOM":
      r.seats[i] = null;
      r.owner = r.owner === g.id ? (r.seats.find((s) => s?.session)?.session ?? null) : r.owner;
      reset(r);
      break;
    case "SET_READY":
      r.seats[i]!.ready = input.payload.ready;
      break;
    case "MOVE_SEAT": {
      const j = input.payload.seat;
      need(j < r.seats.length && !r.seats[j]);
      r.seats[j] = r.seats[i];
      r.seats[i] = null;
      reset(r);
      break;
    }
    case "TRANSFER_OWNER": {
      const owner = r.seats[input.payload.seat]?.session;
      need(g.id === r.owner && owner);
      r.owner = owner;
      reset(r);
      break;
    }
    case "SET_BOT": {
      const { seat, difficulty } = input.payload;
      need(g.id === r.owner && seat < r.seats.length && !r.seats[seat]?.session);
      r.seats[seat] = difficulty ? bot(difficulty, seat) : null;
      reset(r);
      break;
    }
    case "START_MATCH":
      need(g.id === r.owner && r.seats.every((s) => s?.ready), "NOT_READY");
      next.match = deal(r.seats.length, now, {
        ...(r.settings.version === "0.3.0"
          ? v03(r.seats.length)
          : r.settings.version === "0.2.0"
            ? v02(r.seats.length)
            : defaults),
        durations: { ...defaults.durations, ...r.settings.timers },
      });
      r.matchId = randomUUID();
      break;
  }
}
export class Rooms {
  private readonly store: RoomStore;
  private readonly now: () => number;
  private readonly live = new Map<string, Active>();
  private readonly codes = new Map<string, string>();
  private readonly matches = new Map<string, string>();
  private readonly queues = new Map<string, Promise<void>>();
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly jobs = new Map<string, number>();
  private readonly online = new Set<string>();
  private stopped = false;
  notify: (state: Active, previous?: Active) => void = () => {};
  constructor(store: RoomStore, now: () => number = Date.now) {
    this.store = store;
    this.now = now;
  }
  async resume(states: Active[], online: string[]) {
    for (const id of online) this.online.add(id);
    for (const state of states) {
      this.index(state);
      if (state.room.owner) await this.wake(state.room.id);
    }
    await this.restoreQueue();
  }
  async wake(id: string) {
    if (id === "quick") return this.quick();
    await this.serial(id, async () => {
      await this.catchup(id, this.now());
      this.schedule(this.get(id));
    });
  }
  async recover() {
    for (const state of await this.store.load()) {
      this.index(state);
      await this.serial(state.room.id, async () => {
        await this.catchup(state.room.id, this.now());
        const a = this.get(state.room.id);
        if (a.match && !a.match.result) {
          const next = structuredClone(a);
          for (const s of next.room.seats)
            if (s?.session && s.disconnectAt === null) s.disconnectAt = this.now() + grace;
          await this.commit(a, next, this.now());
        } else this.schedule(a);
      });
    }
    await this.restoreQueue();
  }
  private queue = emptyQueue();
  quickNotify: (id: string, state: QuickState) => void = () => {};
  private async restoreQueue() {
    this.queue = (await this.store.readQueue()) ?? emptyQueue();
    await this.quick();
  }
  async quickStats() {
    return metrics(this.queue, await this.store.completed());
  }
  private playing(id: string) {
    return this.forGuest(id).find((a) => a.match && !a.match.result);
  }
  private armQueue(retry = false) {
    const due = retry ? this.now() + 1500 : nextDeadline(this.queue);
    clearTimeout(this.timers.get("quick"));
    this.timers.delete("quick");
    if (this.stopped) return;
    if (this.onDeadline) this.onDeadline("quick", Number.isFinite(due) ? due : null);
    else if (Number.isFinite(due))
      this.timers.set(
        "quick",
        setTimeout(() => void this.quick().catch(() => {}), Math.max(1, due - this.now())).unref(),
      );
  }
  async quick(g?: Guest, input?: QuickCommand) {
    await this.serial("quick", async () => {
      const now = this.now();
      if (g) {
        need(g.expires > now, "UNAUTHENTICATED");
        const active = this.playing(g.id);
        if (active) {
          need(active.room.quick, "MATCH_STARTED");
          const ticket = active.room.quickTickets?.[seatOf(active.room, g.id)];
          if (ticket) this.quickNotify(g.id, { status: "connecting", ticket });
          this.notify(active);
          return;
        }
      }
      const old = this.queue,
        q = structuredClone(old);
      const { start, notices } = advanceQueue(q, this.online, now, g, input);
      let a: Active | undefined;
      if (start.length) {
        const host = start[0],
          ai = start.length === 1;
        const room = newRoom(
          host,
          { maxPlayers: 2, version: "0.2.0", timers: {}, botConfig: ai ? ["Normal"] : [] },
          start.map((x) => ({ ...human(x), ready: true })),
        );
        room.quickTickets = start.map((x) => old.entries.find((t) => t.guest.id === x.id)!.ticket);
        if (ai) room.seats.push(bot("Normal", 1));
        a = { room, match: null };
        lobby(
          a,
          host,
          { type: "START_MATCH", requestId: randomUUID(), roomId: room.id, payload: {} },
          now,
        );
        room.quick = ai ? "ai" : "human";
      }
      if (JSON.stringify(old) !== JSON.stringify(q)) {
        try {
          await this.store.writeQueue(q, now, a);
        } catch (e) {
          this.armQueue(true);
          throw e;
        }
        this.queue = q;
      }
      this.armQueue();
      if (a) {
        this.index(a);
        this.schedule(a);
        for (const [i, guest] of start.entries())
          this.quickNotify(guest.id, { status: "connecting", ticket: a.room.quickTickets![i] });
        this.notify(a);
      }
      for (const [id, state] of notices) this.quickNotify(id, state);
      const prior = new Map(old.entries.map((t) => [t.guest.id, t]));
      for (const t of q.entries)
        if (g?.id === t.guest.id || JSON.stringify(prior.get(t.guest.id)) !== JSON.stringify(t))
          this.quickNotify(t.guest.id, view(t, now));
    });
  }
  private index(a: Active) {
    this.live.set(a.room.id, a);
    this.codes.set(a.room.code, a.room.id);
    if (a.room.matchId) this.matches.set(a.room.matchId, a.room.id);
  }
  get(id: string) {
    const a = this.live.get(id);
    need(a?.room.owner, "NOT_FOUND", 404);
    return a;
  }
  byCode(code: string, session = "") {
    const a = this.get(this.codes.get(code) ?? "");
    need(!a.room.quick || seatOf(a.room, session) >= 0, "NOT_FOUND", 404);
    return a;
  }
  forGuest(id: string) {
    return [...this.live.values()].filter((a) => a.room.owner && seatOf(a.room, id) >= 0);
  }
  async create(g: Guest, settings: Settings) {
    const seats: (Seat | null)[] = Array(settings.maxPlayers).fill(null);
    seats[0] = human(g);
    settings.botConfig.forEach((d, i) => {
      seats[i + 1] = bot(d, i + 1);
    });
    for (let n = 0; n < 8; n++) {
      const room = newRoom(g, settings, seats);
      if (await this.store.create(room, this.now())) {
        this.index({ room, match: null });
        return room;
      }
    }
    throw new Fault("ROOM_CREATE_FAILED", 503);
  }
  private serial<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const last = this.queues.get(id) ?? Promise.resolve();
    const result = last.then(fn);
    const tail = result.then(
      () => {},
      () => {},
    );
    this.queues.set(id, tail);
    void tail.then(() => {
      if (this.queues.get(id) === tail) this.queues.delete(id);
    });
    return result;
  }
  private async commit(before: Active, next: Active, now: number, receipt?: Receipt) {
    if (next.room.matchId !== before.room.matchId) {
      for (const s of next.room.seats)
        if (s?.session)
          s.disconnectAt = next.match && !this.online.has(s.session) ? now + grace : null;
    }
    next.room.revision++;
    await this.store.save(before, next, now, receipt);
    this.index(next);
    this.notify(next, before);
    this.schedule(next);
    if (before.match && (next.match?.result || next.room.matchId !== before.room.matchId)) {
      for (let i = 0; i < before.room.seats.length; i++)
        this.jobs.delete(before.room.matchId + "/" + i);
    }
  }
  private async catchup(id: string, now: number) {
    for (;;) {
      const a = this.get(id),
        m = a.match;
      if (!m || m.deadline === null) return;
      const disconnected = a.room.seats
        .map((s, i) => ({ at: s?.disconnectAt, i }))
        .filter((x) => x.at != null && m.seats[x.i].status !== "eliminated")
        .sort((x, y) => x.at! - y.at!)[0];
      const lost = disconnected && disconnected.at! < m.deadline;
      const due = lost ? disconnected.at! : m.deadline;
      if (due > now) return;
      const next = structuredClone(a);
      next.match = await apply(
        m,
        lost
          ? { actor: disconnected.i, token: m.token, action: { type: "RESIGN" } }
          : { actor: null, token: m.token, action: { type: "TIMEOUT" } },
        due,
      );
      await this.commit(a, next, due);
    }
  }
  onDeadline?: (id: string, due: number | null) => void;
  private schedule(a: Active) {
    const r = a.room,
      m = a.match;
    clearTimeout(this.timers.get(r.id));
    this.timers.delete(r.id);
    if (this.stopped || !m || m.deadline === null) {
      this.onDeadline?.(r.id, null);
      return;
    }
    const deadlines = r.seats.flatMap((s, i) =>
      s?.disconnectAt != null && m.seats[i].status !== "eliminated" ? [s.disconnectAt] : [],
    );
    const due = Math.min(m.deadline, ...deadlines);
    const wake = () => {
      if (this.stopped) return;
      void this.serial(r.id, () => this.catchup(r.id, this.now())).catch(() => {
        if (!this.stopped) this.timers.set(r.id, setTimeout(wake, 1000).unref());
      });
    };
    if (this.onDeadline) this.onDeadline(r.id, due);
    else this.timers.set(r.id, setTimeout(wake, Math.max(1, due - this.now())).unref());
    for (const [i, s] of r.seats.entries()) {
      if (!s?.difficulty) continue;
      const key = r.matchId + "/" + i;
      if (this.jobs.get(key) === m.revision) continue;
      const view = playerView(m, i);
      if (!view.self.legalActions.some((t) => t !== "RESIGN")) continue;
      this.jobs.set(key, m.revision);
      void decideIsolated(view, { seed: randomInt(0x7fffffff), difficulty: s.difficulty })
        .then((d) => {
          if (!d.action || this.stopped) return;
          const move: Action = d.action,
            at = this.now();
          return this.serial(r.id, async () => {
            await this.catchup(r.id, at);
            const current = this.get(r.id);
            if (
              current.room.matchId !== r.matchId ||
              current.match?.token !== d.token ||
              current.match.revision !== m.revision
            )
              return;
            const next = structuredClone(current);
            next.match = await apply(current.match, { actor: i, token: d.token, action: move }, at);
            await this.commit(current, next, at);
          });
        })
        .catch(() => {
          /* The persisted phase deadline supplies the fallback. */
        });
    }
  }
  async presence(session: string, connected: boolean) {
    if (connected) this.online.add(session);
    else this.online.delete(session);
    if (this.queue.entries.some((t) => t.guest.id === session) || this.queues.has("quick"))
      await this.quick();
    const now = this.now();
    await Promise.all(
      this.forGuest(session).map((a) =>
        this.serial(a.room.id, async () => {
          await this.catchup(a.room.id, now);
          const current = this.get(a.room.id),
            i = seatOf(current.room, session);
          if (i < 0 || !current.match || current.match.result) return;
          const at = connected ? null : now + grace;
          if (current.room.seats[i]?.disconnectAt === at) return;
          const next = structuredClone(current);
          next.room.seats[i]!.disconnectAt = at;
          await this.commit(current, next, now);
        }),
      ),
    );
  }
  async dispatch(g: Guest, input: Input, at = this.now()) {
    if (input.type === "START_MATCH")
      return this.serial("quick", () => this.dispatchRoom(g, input, at));
    return this.dispatchRoom(g, input, at);
  }
  private async dispatchRoom(g: Guest, input: Input, at: number) {
    const scope = "roomId" in input ? input.roomId : input.matchId;
    const id = "roomId" in input ? scope : this.matches.get(scope);
    if (!id) {
      const saved = await this.store.receipt(scope, g.id, input.requestId);
      need(saved, "NOT_FOUND", 404);
      need(
        saved.digest === createHash("sha256").update(JSON.stringify(input)).digest("hex"),
        "REQUEST_CONFLICT",
        409,
      );
      return saved.ack;
    }
    return this.serial(id, async () => {
      const digest = createHash("sha256").update(JSON.stringify(input)).digest("hex");
      const saved = await this.store.receipt(scope, g.id, input.requestId);
      if (saved) {
        need(saved.digest === digest, "REQUEST_CONFLICT", 409);
        return saved.ack;
      }
      await this.catchup(id, at);
      const current = this.get(id),
        next = structuredClone(current);
      let revision = current.room.revision + 1;
      if (input.type === "START_MATCH")
        for (const s of current.room.seats)
          if (s?.session)
            need(
              !this.queue.entries.some((t) => t.guest.id === s.session) &&
                !this.playing(s.session)?.room.quick,
              "NOT_READY",
            );
      if ("roomId" in input) lobby(next, g, input, at);
      else {
        const m = current.match,
          i = seatOf(current.room, g.id);
        need(m && current.room.matchId === scope && i >= 0, "FORBIDDEN", 403);
        if (input.type === "RESYNC")
          return { requestId: input.requestId, revision: m.revision, matchId: scope };
        need(m.token === input.phaseToken, "STALE_PHASE", 409);
        if (input.type === "PREVIEW_RULE") {
          need(m.phase === "RULE_BUILD" && !m.seats[i].rule && m.seats[i].status === "active");
          return {
            requestId: input.requestId,
            revision: m.revision,
            preview: await runIsolated({
              mode: "REGISTER",
              source: input.payload.source,
              hand: m.seats[i].hand.map((c) => c.value),
              policy: m.config.policy,
              skips: m.config.skipCosts.length,
            }),
          };
        }
        next.match = await apply(m, { actor: i, token: m.token, action: action(input) }, at);
        revision = next.match.revision;
      }
      const ack: Ack = {
        requestId: input.requestId,
        revision,
        ...(next.room.matchId ? { matchId: next.room.matchId } : {}),
      };
      await this.commit(current, next, at, {
        scope,
        session: g.id,
        request: input.requestId,
        digest,
        ack,
      });
      return ack;
    });
  }
  async maintain() {
    const removed = await this.store.prune(this.now());
    for (const id of removed) {
      const a = this.live.get(id);
      if (!a) continue;
      this.live.delete(id);
      this.codes.delete(a.room.code);
      clearTimeout(this.timers.get(id));
      this.timers.delete(id);
      for (const [match, room] of this.matches) if (room === id) this.matches.delete(match);
    }
  }
  async close() {
    this.stopped = true;
    for (const t of this.timers.values()) clearTimeout(t);
    await Promise.all(this.queues.values());
  }
}
