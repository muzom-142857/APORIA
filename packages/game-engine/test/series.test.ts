import { expect, it } from "vitest";
import {
  createMatch,
  reduce,
  playerView,
  validateInvariant,
  v02,
  v03,
  type Action,
  type Match,
} from "../src/index.ts";
import { commit, hypothesis, equivalent } from "@aporia/sequence";
const deck = Array.from({ length: 200 }, (_, i) => ({ id: "c" + i, value: i % 100 }));
function act(m: Match, actor: number, action: Action) {
  return reduce(m, { actor, action, token: m.token }, m.deadline! - 1).state;
}
function start(n = 2, sets = 1) {
  let m = createMatch(deck, n, 0, 0, v02(n, { sets }));
  for (let i = 0; i < n; i++) m = act(m, i, { type: "FINISH_EXCHANGE" });
  for (let i = 0; i < n; i++) m = act(m, i, { type: "LOCK_RULE", source: "formula=n+" + i * 20 });
  return m;
}
function end(m: Match) {
  while (m.phase === "TURN_DECIDE") m = act(m, m.turn, { type: "END_SEQUENCE" });
  return m;
}
it("8항은 같지만 9항부터 다른 가설과 10항 이후의 정의역", () => {
  expect(equivalent(hypothesis("formula=n", 10), hypothesis("formula=n+floor(n/9)", 10), 10)).toBe(
    false,
  );
  expect(hypothesis("formula=0/(11-n)", 10)).toHaveLength(10);
  expect(() => hypothesis("formula=0/(10-n)", 10)).toThrow();
});
it("동시 최종 추론 비공개, 실패 감점과 성공 보상, 카드 유지와 순환", () => {
  let m = end(start(2, 2));
  m = act(m, 0, { type: "SUBMIT_FINAL_GUESS", target: 1, source: "formula=n+20" });
  expect(playerView(m, 1).public.events.some((e) => e.type === "FINAL_GUESS")).toBe(false);
  expect(playerView(m, 1).public.series).not.toHaveProperty("orders");
  expect(() => act(m, 0, { type: "PASS_FINAL_GUESS" })).toThrow();
  m = act(m, 1, { type: "SUBMIT_FINAL_GUESS", target: 0, source: "formula=n+floor(n/9)" });
  expect(m.series?.totals).toEqual([48, -24]);
  expect(m.phase).toBe("KEEP");
  expect(playerView(m, 1).public.series?.history[0]).not.toHaveProperty("costs");
  m = act(m, 0, { type: "KEEP", ids: ["c1"] });
  expect(() => act(m, 0, { type: "KEEP", ids: [] })).toThrow();
  expect(() => act(m, 1, { type: "KEEP", ids: ["c1"] })).toThrow();
  m = act(JSON.parse(JSON.stringify(m)), 1, { type: "KEEP", ids: [] });
  expect(m.first).toBe(1);
  expect(m.seats[0].hand[0].id).toBe("c1");
  expect(
    m.seats.every((s) => !s.rule && s.hand.length === 20 && !s.skipUsed && !s.scoreTicks),
  ).toBe(true);
  validateInvariant(m);
  while (!m.result)
    m = reduce(m, { actor: null, token: m.token, action: { type: "TIMEOUT" } }, m.deadline!).state;
  expect(m.series?.history).toHaveLength(2);
  expect(m.result.winners).toEqual([0]);
});
it("4인 분할 및 독립된 두 번째 예측, 페널티와 생략", () => {
  let m = start(4);
  expect(() => act(m, 0, { type: "GUESS_RULE", target: 1, source: "formula=n" })).toThrow();
  m = act(m, 0, { type: "PLAY", id: "c1" });
  for (let i = 1; i <= 3; i++) m = act(m, i, { type: "PREDICT", value: 1 });
  expect(m.seats.map((s) => s.scoreTicks)).toEqual([-30, 20, 20, 20]);
  expect(m.turn).toBe(0);
  m = act(m, 0, { type: "PLAY", id: "c2" });
  expect(m.phase).toBe("PREDICT_WINDOW");
  expect(m.predictions).toEqual({});
  for (let i = 1; i <= 3; i++) m = act(m, i, { type: "PREDICT", value: 9 });
  expect(m.turn).toBe(1);
  expect(m.seats[1].nextIndex).toBe(2);
  m = act(m, 1, { type: "SKIP" });
  expect(m.seats[1].nextIndex).toBe(3);
  expect(m.seats[1].scoreTicks).toBe(14);
});
it("공동 순위는 점유한 보상을 균등 분할하고 매치 무승부", () => {
  let m = end(start(4));
  for (let i = 0; i < 4; i++) m = act(m, i, { type: "PASS_FINAL_GUESS" });
  expect(m.series?.totals).toEqual([21, 21, 21, 21]);
  expect(m.result?.winners).toEqual([0, 1, 2, 3]);
});
it("세트 포기는 최하위, 보상 0", () => {
  let m = act(start(), 0, { type: "FORFEIT_SET" });
  m = act(end(m), 1, { type: "PASS_FINAL_GUESS" });
  expect(m.series?.totals).toEqual([0, 24]);
});
it("단일 공개로 6라운드, 두 장씩이면 8항에서 마감", () => {
  for (const double of [false, true]) {
    let m = start();
    while (m.phase === "TURN_DECIDE") {
      const i = m.turn;
      if (!double && m.series?.played) {
        m = act(m, i, { type: "END_TURN" });
        continue;
      }
      m = act(m, i, { type: "PLAY", id: "c" + (i * 20 + m.seats[i].nextIndex) });
      if (m.phase === "PREDICT_WINDOW") m = act(m, 1 - i, { type: "PASS_PREDICTION" });
    }
    expect(m.phase).toBe("FINAL_DEDUCTION");
    expect(m.series?.round).toBe(double ? 4 : 6);
    expect(m.seats.map((s) => s.nextIndex)).toEqual(double ? [9, 9] : [7, 7]);
    validateInvariant(m);
  }
});

it("v0.3 실험전은 v0.2 세트 구조를 유지하고 모든 비용에 4점을 지급한다", () => {
  for (const n of [2, 3, 4]) {
    const config = v03(n);
    expect(config).toEqual({
      ...v02(n),
      version: "0.3.0",
      policy: { ...v02(n).policy, rewardBands: [[10, 4]] },
    });
    const m = createMatch(deck, n, 0, 0, config);
    expect(playerView(m, 0).public.rulesetVersion).toBe("0.3.0");
    for (const source of ["formula=1", "formula=n", "formula=1+(n-1)^2*3"]) {
      expect(commit(source, [1], m.config.policy, 2).rate).toBe(4);
    }
    expect(commit("formula=1", [1], v02(n).policy, 2).rate).toBe(5);
  }
});
