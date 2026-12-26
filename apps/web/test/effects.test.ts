import { expect, it } from "vitest";
import { effects, lastTransfer } from "../src/table-effects.ts";
import type { Table } from "../src/client.ts";
type E = Table["pub"]["events"][number];
const e = (type: string, seat: number, extra: Partial<E> = {}): E => ({
  seq: 1,
  type,
  seat,
  ticks: undefined,
  value: undefined,
  index: undefined,
  correct: undefined,
  target: undefined,
  ...extra,
});
it("동시 적중 시 공개자부터 정답자까지 확정된 틱만 이동", () => {
  const batch = [
    e("normal", 1, { value: 8 }),
    e("SCORE", 1, { ticks: 24 }),
    e("SCORE", 1, { ticks: -48 }),
    ...[0, 2, 3].map((s) => e("SCORE", s, { ticks: 16 })),
    e("PREDICTION", 0, { correct: true }),
  ];
  expect(effects(batch, [], [])).toEqual([
    { kind: "normal", seat: 1, value: 8 },
    ...[0, 2, 3].map((target) => ({ kind: "transfer", seat: 1, target, ticks: 16 })),
  ]);
});
it("생략·비공개 제출은 이펙트에 값이나 칩을 만들지 않는다", () => {
  expect(effects([e("SCORE", 1, { ticks: -12 }), e("SKIP", 1), e("LOCK_RULE", 0)], [], [])).toEqual(
    [],
  );
});

it("최근 점수 이동은 이후의 오답·생략 뒤에도 공개 기록에서 정확히 복원된다", () => {
  const history = [
    e("normal", 1, { value: 3 }),
    e("SCORE", 1, { ticks: 24 }),
    e("SCORE", 1, { ticks: -48 }),
    e("SCORE", 0, { ticks: 48 }),
    e("PREDICTION", 0, { correct: true }),
    e("normal", 0, { value: 4 }),
    e("PREDICTION", 1, { correct: false }),
    e("SKIP", 1),
  ];
  expect(lastTransfer(history)).toEqual([{ kind: "transfer", seat: 1, target: 0, ticks: 48 }]);
  expect(lastTransfer(history.slice(5))).toEqual([]);
});
