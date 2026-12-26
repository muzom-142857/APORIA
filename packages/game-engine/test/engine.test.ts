import { it, expect } from "vitest";
import {
  type Action,
  type Match,
  createMatch,
  reduce,
  playerView,
  validateInvariant,
} from "../src/index.ts";
import { deal } from "../src/deal.ts";

// Place one copy of 3 and 5 in seat zero. Other seats use their own first value.
function start(n = 2) {
  const deck = Array.from({ length: 200 }, (_, i) => ({ id: `card-${i}`, value: i % 100 }));
  return createMatch(deck, n, 0, 0);
}
function act(m: Match, i: number, action: Action) {
  return reduce(m, { token: m.token, actor: i, action }, m.deadline! - 1).state;
}
function expire(m: Match) {
  return reduce(m, { token: m.token, actor: null, action: { type: "TIMEOUT" } }, m.deadline!).state;
}
function ready(n = 2) {
  let m = expire(start(n));
  for (let i = 0; i < n; i++)
    m = act(m, i, {
      type: "LOCK_RULE",
      source: i === 0 ? "formula=2*n+1" : `formula=${m.seats[i].hand[0].value}`,
    });
  return m;
}
const end = (m: Match) => act(m, m.turn, { type: "END_SEQUENCE" });
const play = (m: Match) =>
  act(m, m.turn, {
    type: "PLAY",
    id: m.seats[m.turn].hand.find(
      (c) => String(c.value) === m.seats[m.turn].rule!.vector[m.seats[m.turn].nextIndex - 1],
    )!.id,
  });
function final(n: number) {
  let m = ready(n);
  while (m.phase === "TURN_DECIDE") m = end(m);
  return m;
}
function guess(m: Match, i: number, target: number, correct = true) {
  return act(m, i, {
    type: m.phase === "FINAL_DEDUCTION" ? "SUBMIT_FINAL_GUESS" : "GUESS_RULE",
    target,
    source: correct ? m.seats[target].rule!.source : "formula=99",
  });
}
it("G01–02 물리 카드 보존과 교환 검증", () => {
  let m = start(4);
  for (const ids of [
    ["other"],
    m.seats[1].hand.slice(0, 1).map((c) => c.id),
    m.seats[0].hand.slice(0, 6).map((c) => c.id),
    ["card-0", "card-0"],
  ]) {
    expect(() => act(m, 0, { type: "EXCHANGE", ids })).toThrow();
    expect(m.discard).toEqual([]);
  }
  for (let i = 0; i < 4; i++)
    for (let j = 0; j < 2; j++)
      m = act(m, i, { type: "EXCHANGE", ids: m.seats[i].hand.slice(0, 5).map((c) => c.id) });
  expect(m.deck).toHaveLength(80);
  expect(m.discard).toHaveLength(40);
  expect(m.seats.every((s) => s.hand.length === 20)).toBe(true);
  expect(() => act(m, 0, { type: "EXCHANGE", ids: ["card-10"] })).toThrow();
  validateInvariant(m);
  validateInvariant(deal(4, 0));
});
it("G03 잠금과 공개 검증", () => {
  let m = expire(start());
  m = act(m, 0, { type: "LOCK_RULE", source: "formula=n" });
  expect(() => act(m, 0, { type: "LOCK_RULE", source: "formula=2" })).toThrow();
  m = expire(m);
  expect(() => act(m, 0, { type: "PLAY", id: "card-0" })).toThrow();
  expect(() => act(m, 1, { type: "PLAY", id: "card-20" })).toThrow();
});
it.each([
  ["pass", 144, 90],
  ["hit", 96, 138],
  ["miss", 144, 90],
] as const)("G04–06 %s", (mode, a, b) => {
  let m = ready();
  m.seats[0].scoreTicks = 120;
  m.seats[1].scoreTicks = 90;
  m = play(m);
  m = act(
    m,
    1,
    mode === "pass"
      ? { type: "PASS_PREDICTION" }
      : { type: "PREDICT", value: mode === "hit" ? 3 : 4 },
  );
  expect(m.seats.map((s) => s.scoreTicks)).toEqual([a, b]);
  expect(m.seats[0].nextIndex).toBe(2);
  expect(m.seats[1].penaltyReveals).toBe(Number(mode === "miss"));
  expect(m.seats[1].normalReveals).toBe(0);
});
it("G07–11 생략과 강제 종료", () => {
  let m = ready();
  m = act(play(m), 1, { type: "PREDICT", value: 99 });
  // Rotate via seat one's strategic skips; wrong predictions consume its missing term.
  m = act(m, 1, { type: "SKIP" });
  m = act(play(m), 1, { type: "PREDICT", value: 99 });
  expect(m.seats[1]).toMatchObject({ skipUsed: 2, scoreTicks: -36, nextIndex: 4 });
  m = act(m, 1, { type: "SKIP" });
  expect(m.seats[1].scoreTicks).toBe(-72);
  m = act(play(m), 1, { type: "PREDICT", value: 99 });
  expect(m.seats[1]).toMatchObject({ status: "ended", nextIndex: 5 });
  expect(() => act(m, 1, { type: "SKIP" })).toThrow();
  expect(() => act(m, 1, { type: "PLAY", id: "card-21" })).toThrow();
  expect(() => act(m, 1, { type: "PREDICT", value: 1 })).toThrow();
  expect(guess(m, 1, 0).result?.winners).toEqual([1]);
});
it.each([true, false])("G12 즉시 추론 %s", (correct) =>
  expect(guess(ready(), 0, 1, correct).result?.winners).toEqual([correct ? 0 : 1]));
it.each([true, false])("G13–14·G24 4인 동시 분할 %s", (all) => {
  let m = play(ready(4));
  const token = m.token;
  m = act(m, 3, { type: "PREDICT", value: all ? 3 : 7 });
  expect(m.token).toBe(token);
  expect(() => act(m, 3, { type: "PREDICT", value: 3 })).toThrow();
  m = act(m, 1, { type: "PREDICT", value: 3 });
  m = act(m, 2, { type: "PREDICT", value: 3 });
  expect(m.seats.map((s) => s.scoreTicks)).toEqual(all ? [-24, 16, 16, 16] : [-24, 24, 24, 0]);
  expect(m.seats[3].penaltyReveals).toBe(all ? 0 : 1);
  expect(m.phase).toBe("TURN_DECIDE");
});
it.each([true, false])("G15–16 추론으로 미공개 행동 취소 %s", (correct) => {
  let m = play(ready(3));
  m = act(m, 2, { type: "PREDICT", value: 3 });
  const token = m.token;
  expect(() => act(m, 1, { type: "GUESS_RULE", target: 0, source: "formula=1/0" })).toThrow();
  m = guess(m, 1, 0, correct);
  expect(m.seats[correct ? 0 : 1].status).toBe("eliminated");
  expect(m.pending).toBeNull();
  expect(m.predictions).toEqual({});
  expect(m.token).toBeGreaterThan(token);
  expect(m.seats[0].hand).toHaveLength(20);
  expect(m.seats.every((s) => s.scoreTicks === 0)).toBe(true);
  expect(m.turn).toBe(correct ? 1 : 0);
});
it.each([
  [true, true, [0, 1]],
  [false, false, [0, 1]],
  [null, null, [0, 1]],
  [false, null, [1]],
  [true, false, [0]],
  [null, true, [1]],
] as const)("G17–19 최종 %s/%s", (a, b, winners) => {
  let m = final(2);
  for (const [i, result] of [a, b].entries())
    m = result === null ? act(m, i, { type: "PASS_FINAL_GUESS" }) : guess(m, i, 1 - i, result);
  expect(m.result?.winners).toEqual(winners);
  expect(m.phase).toBe("FINISHED");
});
it("G20–21 순환 정답과 동률 기준", () => {
  const m = final(3);
  m.seats[0].scoreTicks = -6;
  m.seats[1].hits = 1;
  m.seats[2].hits = 1;
  m.seats[1].normalReveals = 1;
  m.seats[1].entries = [{ kind: "normal", index: 1, card: m.seats[1].hand.shift()! }];
  m.seats[1].nextIndex = 2;
  const done = guess(guess(guess(m, 0, 1), 1, 2), 2, 0);
  expect(done.result?.ranking).toEqual([[1], [2], [0]]);
});
it("G22–25 20장과 3회 생략, 단독 활성 턴", () => {
  const setup = start();
  // Seat zero holds 0..18 and 22, matching n-1 except for three skipped positions.
  [setup.seats[0].hand[19], setup.seats[1].hand[2]] = [
    setup.seats[1].hand[2],
    setup.seats[0].hand[19],
  ];
  let m = expire(setup);
  m = act(m, 0, { type: "LOCK_RULE", source: "formula=n-1" });
  m = expire(m);
  m = act(play(m), 1, { type: "PASS_PREDICTION" });
  m = end(m);
  for (let j = 0; j < 18; j++) m = play(m);
  for (let j = 0; j < 3; j++) m = act(m, 0, { type: "SKIP" });
  m = play(m);
  expect(m.phase).toBe("FINAL_DEDUCTION");
  expect(m.seats[0]).toMatchObject({
    status: "ended",
    nextIndex: 24,
    normalReveals: 20,
    skipUsed: 3,
    hand: [],
  });
  expect(() => act(m, 0, { type: "PLAY", id: "card-22" })).toThrow();
});
it("G23 만료 경계와 리플레이·재접속·정보 경계", () => {
  const m = play(ready(3));
  const a = act(m, 1, { type: "PREDICT", value: 77 }),
    b = act(m, 1, { type: "PASS_PREDICTION" });
  expect(playerView(a, 2)).toEqual(playerView(b, 2));
  expect(playerView(a, 1).self.prediction).toBe(77);
  expect(JSON.stringify(playerView(a, 2))).not.toContain("card-0");
  expect(() =>
    reduce(m, { token: m.token, actor: 1, action: { type: "PASS_PREDICTION" } }, m.deadline!),
  ).toThrow("EXPIRED");
  expect(() =>
    reduce(m, { token: 0, actor: null, action: { type: "TIMEOUT" } }, m.deadline!),
  ).toThrow("STALE_PHASE");
  function replay(n: number) {
    let s = start(n);
    while (!s.result) s = expire(s);
    return s;
  }
  for (const n of [2, 3, 4]) {
    const s = replay(n);
    expect(replay(n)).toEqual(s);
    expect(playerView(JSON.parse(JSON.stringify(s)), 0)).toEqual(playerView(s, 0));
  }
  expect(act(m, 0, { type: "RESIGN" }).turn).toBe(1);
});
it("최종 제출의 적중 여부와 가설은 다른 좌석에 보이지 않는다", () => {
  const m = final(3),
    good = guess(m, 1, 2),
    bad = guess(m, 1, 2, false);
  expect(playerView(good, 0)).toEqual(playerView(bad, 0));
  expect(playerView(good, 1).self.finalGuess).not.toHaveProperty("correct");
  expect(() => guess(good, 1, 0)).toThrow();
});
it("마지막 동점 기준은 적은 생략 횟수", () => {
  let m = ready();
  m = act(m, 0, { type: "SKIP" });
  m = end(end(m));
  m.seats[0].scoreTicks = m.seats[1].scoreTicks;
  expect(expire(m).result?.ranking).toEqual([[1], [0]]);
});
it("새 결정 단계와 교환 단계에서 기권", () => {
  const m = act(start(3), 1, { type: "RESIGN" });
  expect(expire(expire(m)).phase).toBe("TURN_DECIDE");
  expect(act(m, 0, { type: "RESIGN" }).result?.winners).toEqual([2]);
});

it.each([2,3,4])("고정 시드 명령열로 %i인 경기 재생", count => {
  let seed = 20261226 + count;
  function random(limit: number) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return Math.floor((seed / 4294967296) * limit);
  }
  let m = ready(count);
  const initial = structuredClone(m);
  const log: {i: number; action: Action}[] = [];
  function submit(i: number, action: Action) {
    log.push({i, action});
    m = act(m, i, action);
  }
  while (!m.result && log.length < 300) {
    if (m.phase === "TURN_DECIDE") {
      const view = playerView(m,m.turn).self;
      const card = view.hand.find(c=>String(c.value)===view.nextValue);
      if (card && random(4)!==0) submit(m.turn,{type:"PLAY",id:card.id});
      else if (view.legalActions.includes("SKIP")) submit(m.turn,{type:"SKIP"});
      else submit(m.turn,{type:"END_SEQUENCE"});
    } else if (m.phase === "PREDICT_WINDOW") {
      const i=m.seats.findIndex((_,id)=>playerView(m,id).self.legalActions.includes("PREDICT"));
      submit(i,random(3)===0?{type:"PASS_PREDICTION"}:{type:"PREDICT",value:random(100)});
    } else {
      const i=m.seats.findIndex((_,id)=>playerView(m,id).self.legalActions.includes("PASS_FINAL_GUESS"));
      submit(i,{type:"PASS_FINAL_GUESS"});
    }
  }
  expect(m.phase).toBe("FINISHED");
  expect(log.reduce((state,{i,action})=>act(state,i,action),initial)).toEqual(m);
});
