import { expect, it } from "vitest";
import { simulate, csv } from "../src/index.ts";

it.each([2, 3, 4])("%i인 재현과 공개 결과", (seats) => {
  const options = { seed: 20261226, seats, budget: 80 };
  const a = simulate(options);
  expect(simulate(options)).toEqual(a);
  expect(a.players).toHaveLength(seats);
  expect(a.players.every((p) => Number.isInteger(p.scoreTicks))).toBe(true);
  expect(a.winners.length).toBeGreaterThan(0);
  expect(a.commands).toBeLessThan(1024);
  expect(csv([a]).split("\n")).toHaveLength(seats + 1);
  expect(JSON.stringify(a)).not.toMatch(/"hand"|"vector"|"source"|"deck"/);
  const reverse = simulate({ ...options, first: (a.first + 1) % seats });
  expect(reverse.first).not.toBe(a.first);
});
it("0 탐색 예산으로도 세 난이도 모두 완주", () => {
  const r = simulate({ seed: 11, seats: 3, budget: 0, difficulties: ["Hard", "Normal", "Easy"] });
  expect(r.winners).toEqual([0, 1, 2]);
  expect(() => simulate({ seed: 0, seats: 4, difficulties: ["Hard"] })).toThrow();
});
