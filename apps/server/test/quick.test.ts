import { expect, it } from "vitest";
import { advanceQueue, emptyQueue, metrics } from "../src/quick.ts";
import { quickCommand } from "@aporia/protocol";
import { randomUUID } from "node:crypto";
function setup() {
  const q = emptyQueue(),
    online = new Set(["a", "b", "c", "d"]);
  const run = (id: string, now: number, type: "JOIN" | "CANCEL" | "ACCEPT" | "SYNC", offer = "") =>
    advanceQueue(q, online, now, { id, name: id, expires: 999999 }, {
      type,
      ticket: id,
      offer,
    } as Parameters<typeof advanceQueue>[4]);
  return { q, online, run };
}
it("cancel wins before final accept, stale offers cannot start another room", () => {
  const { q, run } = setup();
  for (const id of "abc") run(id, 0, "JOIN");
  const old = q.entries[0].offer;
  run("a", 1, "ACCEPT", old);
  run("b", 2, "CANCEL");
  expect(q.entries.map((t) => t.ticket)).toEqual(["a", "c"]);
  expect(q.entries[0].offer).not.toBe(old);
  run("b", 3, "JOIN");
  run("a", 4, "ACCEPT", old);
  expect(run("c", 5, "ACCEPT", q.entries[0].offer).start).toHaveLength(0);
  expect(run("a", 6, "ACCEPT", q.entries[0].offer).start).toHaveLength(2);
  expect(run("a", 7, "CANCEL").start).toHaveLength(0);
  expect(metrics(q, 1)).toMatchObject({
    meanWaitMs: 6,
    medianWaitMs: 6,
    completionRate: 1,
    cancelRate: 1 / 3,
  });
});
it("offline grace preserves priority then releases the reservation", () => {
  const { q, online, run } = setup();
  run("a", 0, "JOIN");
  run("b", 1, "JOIN");
  online.delete("a");
  advanceQueue(q, online, 2);
  online.add("a");
  run("a", 8001, "SYNC");
  expect(q.entries[0].joined).toBe(0);
  online.delete("a");
  advanceQueue(q, online, 8002);
  advanceQueue(q, online, 16002);
  expect(q.entries).toHaveLength(0);
  expect(
    quickCommand.safeParse({ type: "JOIN", ticket: randomUUID(), opponent: "b" }).success,
  ).toBe(false);
});
it("late accepts cannot steal an earlier guest's place or renew an expired offer", () => {
  const { q, run } = setup();
  run("a", 0, "JOIN");
  run("b", 1, "JOIN");
  run("c", 2, "JOIN");
  const offer = q.entries[0].offer;
  run("a", 3, "ACCEPT", offer);
  const expired = run("b", 15001, "ACCEPT", offer);
  expect(expired.notices.get("b")).toEqual({ status: "cancelled", reason: "timeout" });
  expect(q.entries.map((t) => t.ticket)).toEqual(["a", "c"]);
  expect(q.entries[0].joined).toBe(0);
  expect(q.entries[0].accepted).toBeUndefined();
  expect(q.entries[0].offer).not.toBe(offer);
  expect(q.entries[0].offer).toBe(q.entries[1].offer);
});
