import { parseArgs } from "node:util";
import { simulate, csv } from "./index.ts";
import { profiles, type Difficulty } from "@aporia/bot";

function integer(s: string | undefined, fallback: number, min: number, max: number) {
  if (s === undefined) return fallback;
  const n = Number(s);
  if (!/^\d+$/.test(s) || !Number.isSafeInteger(n) || n < min || n > max)
    throw new Error("숫자 옵션 범위를 확인하세요.");
  return n;
}
try {
  const args = process.argv.slice(2);
  if (args[0] === "--") args.shift();
  const { values } = parseArgs({
    args,
    options: {
      matches: { type: "string" },
      seed: { type: "string" },
      seats: { type: "string" },
      budget: { type: "string" },
      format: { type: "string", default: "json" },
      difficulty: { type: "string" },
    },
  });
  const count = integer(values.matches, 1, 1, 100000),
    seed = integer(values.seed, 20261226, 0, 0xffffffff);
  const fixed = values.seats === undefined ? null : integer(values.seats, 2, 2, 4);
  const budget = integer(values.budget, 240, 0, 20000);
  if (values.format !== "json" && values.format !== "csv")
    throw new Error("출력 형식은 json 또는 csv입니다.");
  if (values.difficulty && !Object.hasOwn(profiles, values.difficulty))
    throw new Error("난이도는 Easy, Normal, Hard 중 하나입니다.");
  const reports = Array.from({ length: count }, (_, i) => {
    const seats = fixed ?? 2 + (i % 3);
    return simulate({
      seed: (seed + i) >>> 0,
      seats,
      budget,
      difficulties: values.difficulty
        ? Array<Difficulty>(seats).fill(values.difficulty as Difficulty)
        : undefined,
    });
  });
  console.log(values.format === "csv" ? csv(reports) : JSON.stringify(reports, null, 2));
} catch (error) {
  console.error(error instanceof Error ? error.message : "실행 실패");
  process.exitCode = 1;
}
