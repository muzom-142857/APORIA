import { expect, it } from "vitest";
import { createMatch, playerView, reduce, type Match, type Action } from "@aporia/game-engine";
import { decide, type Difficulty } from "../src/index.ts";
import { decideIsolated } from "../src/worker.ts";
import { plan } from "../src/plan.ts";

const setup = () =>
  createMatch(
    Array.from({ length: 200 }, (_, i) => ({ id: "c" + i, value: i % 100 })),
    3,
    0,
    0,
  );
const act = (m: Match, actor: number, action: Action) =>
  reduce(m, { actor, action, token: m.token }, 0).state;
function window() {
  let m = setup();
  for (let i = 0; i < 3; i++) m = act(m, i, { type: "FINISH_EXCHANGE" });
  for (let i = 0; i < 3; i++) m = act(m, i, { type: "LOCK_RULE", source: `formula=n-1+${i * 20}` });
  for (let t = 0; t < 3; t++) {
    m = act(m, t, { type: "PLAY", id: m.seats[t].hand[0].id });
    for (let j = 1; j < 3; j++) m = act(m, (t + j) % 3, { type: "PASS_PREDICTION" });
  }
  return act(m, 0, { type: "PLAY", id: m.seats[0].hand[0].id });
}
it("중복 카드 소모와 생략 비용을 반영한 최대 득점", () => {
  expect(plan(["2", "3", "2", "7"], [2, 2, 7], 4, [2, 4, 6])).toEqual({
    gain: 10,
    moves: ["play", "skip", "play", "play"],
  });
  expect(plan(["99", "1"], [1], 2, [2])).toEqual({ gain: 0, moves: [] });
});
it.each([
  "Easy",
  "Normal",
  "Hard",
] as Difficulty[])("숨은 상태만 바꾸어도 같은 %s 결정", (difficulty) => {
  const m = window();
  const a = act(m, 2, { type: "PREDICT", value: 0 });
  const b = act(m, 2, { type: "PREDICT", value: 98 });
  // Different decks, rival hand identifiers and unrevealed suffixes are invisible to seat one.
  b.deck.reverse();
  b.seats[2].hand[1].id = "private-card";
  b.seats[0].rule!.source = "formula=0";
  b.seats[0].rule!.vector[22] = "99";
  const left = playerView(a, 1),
    right = playerView(b, 1);
  expect(left).toEqual(right);
  const options = { difficulty, seed: 78, budget: 120 };
  const chosen = decide(left, options);
  expect(decide(right, options)).toEqual(chosen);
  expect(chosen.action).not.toBeNull();
  expect(() => act(m, 1, chosen.action!)).not.toThrow();
});
it("기한 만료 대체 명령과 오래된 단계 토큰", async () => {
  const m = setup(),
    view = playerView(m, 0);
  const options = { difficulty: "Normal" as const, seed: 74, budget: 100 };
  const expired = await decideIsolated(view, options, 1);
  expect(expired.action).toEqual({ type: "FINISH_EXCHANGE" });
  expect(await decideIsolated(view, options, 3000)).toEqual(decide(view, options));
  let next = m;
  for (let i = 0; i < 3; i++) next = act(next, i, { type: "FINISH_EXCHANGE" });
  expect(() =>
    reduce(next, { actor: 0, token: expired.token, action: expired.action! }, 0),
  ).toThrow("STALE_PHASE");
  expect(decide(playerView(next, 1), { ...options, budget: 0 }).action).toEqual({
    type: "LOCK_RULE",
    source: "formula=20",
  });
});
