import { expect, it } from "vitest";
import { admissible, infer, select, styles } from "../src/lab.ts";
import { library, pathStats } from "../src/library.ts";
import { equivalent, hypothesis } from "@aporia/sequence";
import { v02, createMatch, playerView } from "@aporia/game-engine";
it("중복 카드, 순차 생략, 진행 상한과 독립 등록 조건", () => {
  const counts = new Uint8Array(100);
  counts[2] = 2;
  counts[4] = 1;
  expect(pathStats([2, 2, 2, 3, 4, 2], counts.slice(), 6, 2)).toMatchObject({
    played: 3,
    required: 2,
  });
  expect(pathStats([2, 2, 2, 3, 4, 2], counts, 6, 1).played).toBe(2);
  expect(["A", "B", "C", "D"].map((g) => admissible(g as "A" | "B" | "C" | "D", 2, 3))).toEqual([
    true,
    false,
    true,
    false,
  ]);
});
it("독립 후보군과 비공개 검증 항", () => {
  const db = library(10).flat();
  expect(new Set(db.map((c) => c.kind)).size).toBe(12);
  expect(db.filter((c) => c.kind === "branch").length).toBeGreaterThan(500);
  const obs = Array.from({ length: 8 }, (_, i) => ({ index: i + 1, value: i + 1 }));
  const model = infer(obs, 9, 10, 20000);
  expect(model.best?.key).toBe(hypothesis("formula=n", 10).join(","));
  expect(model.candidates.has(hypothesis("formula=n+floor(n/9)", 10).join(","))).toBe(false);
  expect(equivalent(hypothesis("formula=n", 12), hypothesis("formula=n+floor(n/11)", 12), 12)).toBe(
    false,
  );
});
it("전략별 자유 선택과 예산별 실제 검색량", () => {
  const m = createMatch(
    Array.from({ length: 200 }, (_, i) => ({ id: String(i), value: i % 100 })),
    2,
    0,
    0,
    v02(2),
  );
  const v = playerView(m, 0);
  const searches = [600, 4000, 20000].map((b) =>
    select(
      v.self.hand.map((c) => c.value),
      v.public.rules,
      b,
      styles[0],
      "D",
    ),
  );
  expect(searches[0].visited).toBeLessThan(searches[1].visited);
  expect(searches[1].visited).toBeLessThan(searches[2].visited);
  for (const r of searches) {
    expect(r.best!.played).toBeGreaterThanOrEqual(3);
    expect(r.unique).toBeLessThanOrEqual(r.visited);
  }
});
it("중복 벡터는 한 번만 평가하고 후보별 비용과 진행량을 기록한다", () => {
  const m = createMatch(
    Array.from({ length: 200 }, (_, i) => ({ id: String(i), value: i % 100 })),
    2,
    0,
    0,
    v02(2),
  );
  const v = playerView(m, 0),
    keys = new Set<string>();
  const search = select(
    v.self.hand.map((c) => c.value),
    v.public.rules,
    4000,
    "Deceptive",
    "A",
    (candidate) => {
      expect(keys.has(candidate.c.key)).toBe(false);
      expect(candidate.cost).toBeLessThanOrEqual(10);
      expect(candidate.played + candidate.required).toBeLessThanOrEqual(8);
      keys.add(candidate.c.key);
    },
  );
  expect(keys.size).toBe(search.unique);
});
