import type { Queue } from "./quick.ts";
import { readFile } from "node:fs/promises";
import { Pool } from "pg";
import { playerView, type Match } from "@aporia/game-engine";
import type { Active, Guest, Receipt, Room } from "./types.ts";
import { need } from "./types.ts";

export interface SQL {
  query: (sql: string, params?: unknown[]) => Promise<{ rows: Record<string, unknown>[] }>;
}
export interface Database extends SQL {
  transaction<T>(fn: (sql: SQL) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}
export function postgres(url: string): Database {
  const pool = new Pool({ connectionString: url, max: 8 });
  pool.on("error", () => console.error("데이터베이스 연결 오류"));
  return {
    query: (s, p) => pool.query(s, p),
    close: () => pool.end(),
    async transaction(fn) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const v = await fn(client);
        await client.query("COMMIT");
        return v;
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      } finally {
        client.release();
      }
    },
  };
}
export class Store {
  readonly db: Database;
  constructor(db: Database) {
    this.db = db;
  }
  async migrate() {
    await this.db.query(
      "CREATE TABLE IF NOT EXISTS matchmaking(id integer primary key,data jsonb,completed integer default 0)",
    );
    await this.db.query(
      await readFile(new URL("../migrations/001_initial.sql", import.meta.url), "utf8"),
    );
  }
  async newGuest(g: Guest, hash: string) {
    await this.db.query("INSERT INTO guest_sessions VALUES($1,$2,$3,$4)", [
      g.id,
      g.name,
      hash,
      g.expires,
    ]);
  }
  async guest(hash: string, now: number): Promise<Guest | null> {
    const {
      rows: [r],
    } = await this.db.query(
      "SELECT id,display_name,expires_at FROM guest_sessions WHERE credential_hash=$1 AND expires_at>$2",
      [hash, now],
    );
    return r
      ? { id: String(r.id), name: String(r.display_name), expires: Number(r.expires_at) }
      : null;
  }
  async create(room: Room, now: number) {
    const result = await this.db.query(
      "INSERT INTO rooms VALUES($1,$2,$3,$4,$5) ON CONFLICT(code) DO NOTHING RETURNING id",
      [room.id, room.code, room.revision, JSON.stringify(room), now],
    );
    return result.rows.length === 1;
  }
  async load(): Promise<Active[]> {
    const { rows } = await this.db.query(
      "SELECT r.snapshot,m.private_snapshot FROM rooms r LEFT JOIN matches m ON m.id=(r.snapshot->>'matchId')::uuid WHERE r.snapshot->>'owner' IS NOT NULL",
    );
    return rows.map((r) => ({
      room: r.snapshot as Room,
      match: r.private_snapshot as Match | null,
    }));
  }
  async receipt(scope: string, session: string, request: string) {
    const {
      rows: [r],
    } = await this.db.query(
      "SELECT digest,ack FROM command_receipts WHERE scope=$1 AND session_id=$2 AND request_id=$3",
      [scope, session, request],
    );
    return r as Pick<Receipt, "digest" | "ack"> | undefined;
  }
  async save(before: Active, next: Active, now: number, receipt?: Receipt) {
    await this.db.transaction((db) => this.persist(db, before, next, now, receipt));
  }
  async readQueue() {
    return (await this.db.query("SELECT data FROM matchmaking WHERE id=1")).rows[0]?.data as
      | Queue
      | undefined;
  }
  async completed() {
    return Number(
      (await this.db.query("SELECT completed FROM matchmaking WHERE id=1")).rows[0]?.completed ?? 0,
    );
  }
  async writeQueue(q: Queue, now: number, a?: Active) {
    await this.db.transaction(async (db) => {
      await db.query(
        "INSERT INTO matchmaking(id,data) VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET data=excluded.data",
        [JSON.stringify(q)],
      );
      if (a) {
        const r = a.room;
        await db.query("INSERT INTO rooms VALUES($1,$2,$3,$4,$5)", [
          r.id,
          r.code,
          r.revision,
          JSON.stringify(r),
          now,
        ]);
        await this.persist(db, { room: { ...r, matchId: null }, match: null }, a, now);
      }
    });
  }
  private async persist(db: SQL, before: Active, next: Active, now: number, receipt?: Receipt) {
    const { room: r, match: m } = next;
    if (r.quick === "human" && m?.result && !before.match?.result && m.result.reason !== "survivor")
      await db.query("UPDATE matchmaking SET completed=completed+1 WHERE id=1");
    const update = await db.query(
      "UPDATE rooms SET revision=$1,snapshot=$2,updated_at=$3 WHERE id=$4 AND revision=$5 RETURNING id",
      [r.revision, JSON.stringify(r), now, r.id, before.room.revision],
    );
    need(update.rows.length, "CONCURRENT_WRITE", 409);
    if (m && (m.revision !== before.match?.revision || r.matchId !== before.room.matchId)) {
      await db.query(
        `INSERT INTO matches VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(id) DO UPDATE SET phase=excluded.phase,revision=excluded.revision,deadline=excluded.deadline,private_snapshot=excluded.private_snapshot,updated_at=excluded.updated_at`,
        [
          r.matchId,
          r.id,
          m.rulesetVersion,
          m.phase,
          m.revision,
          m.deadline,
          JSON.stringify(m),
          now,
        ],
      );
      if (r.matchId !== before.room.matchId)
        for (const [i, s] of r.seats.entries()) {
          need(s);
          await db.query("INSERT INTO match_seats VALUES($1,$2,$3,$4,$5)", [
            r.matchId,
            i,
            s.session,
            s.difficulty ? "bot" : "human",
            s.name,
          ]);
        }
      const events = playerView(m, 0).public.events.slice(
        r.matchId === before.room.matchId ? (before.match?.events.length ?? 0) : 0,
      );
      for (const e of events)
        await db.query("INSERT INTO match_events VALUES($1,$2,$3,$4)", [
          r.matchId,
          e.seq,
          JSON.stringify(e),
          now,
        ]);
    }
    if (receipt)
      await db.query("INSERT INTO command_receipts VALUES($1,$2,$3,$4,$5,$6)", [
        r.id,
        receipt.scope,
        receipt.session,
        receipt.request,
        receipt.digest,
        JSON.stringify(receipt.ack),
      ]);
  }
  async replay(id: string, session: string) {
    const {
      rows: [r],
    } = await this.db.query(
      "SELECT m.private_snapshot,s.seat_id FROM matches m JOIN match_seats s ON s.match_id=m.id WHERE m.id=$1 AND s.session_id=$2",
      [id, session],
    );
    need(r, "NOT_FOUND", 404);
    const { rows: roster } = await this.db.query(
      "SELECT seat_id,display_name,kind FROM match_seats WHERE match_id=$1 ORDER BY seat_id",
      [id],
    );
    return {
      matchId: id,
      roster: roster.map((s) => ({
        seat: Number(s.seat_id),
        name: String(s.display_name),
        kind: String(s.kind),
      })),
      ...playerView(r.private_snapshot as Match, Number(r.seat_id)).public,
    };
  }
  async prune(now: number) {
    const day = 86400000;
    return this.db.transaction(async (db) => {
      await db.query("DELETE FROM guest_sessions WHERE expires_at<=$1", [now]);
      const removed = await db.query(
        `DELETE FROM rooms WHERE
    (updated_at<$1 AND (snapshot->>'matchId' IS NULL OR EXISTS(SELECT 1 FROM matches WHERE matches.id=(rooms.snapshot->>'matchId')::uuid AND phase='FINISHED')))
    OR (updated_at<$2 AND snapshot->>'matchId' IS NULL AND NOT EXISTS(SELECT 1 FROM matches WHERE room_id=rooms.id))
    RETURNING id`,
        [now - 30 * day, now - day],
      );
      const old = await db.query(
        "DELETE FROM matches WHERE phase='FINISHED' AND updated_at<$1 AND NOT EXISTS(SELECT 1 FROM rooms WHERE snapshot->>'matchId'=matches.id::text) RETURNING id",
        [now - 30 * day],
      );
      for (const r of old.rows)
        await db.query("DELETE FROM command_receipts WHERE scope=$1", [r.id]);
      return removed.rows.map((r) => String(r.id));
    });
  }
}
