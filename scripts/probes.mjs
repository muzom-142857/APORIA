import { infer, select } from "../packages/bot/src/lab.ts";
import { library } from "../packages/bot/src/library.ts";
import { hypothesis } from "../packages/sequence/src/index.ts";
import { v02 } from "../packages/game-engine/src/model.ts";
import { readFileSync } from "node:fs";
const samples = [];
for (let x = 1; x <= 10; x++) {
  samples.push(
    ["familiar", "formula=" + x + "+2*(n-1)"],
    ["unseen", "initial=" + x + "\nnext=(prev+31)%97"],
    ["independent", "initial=" + x + "\nnext=(prev*3+digitSum(n))%89"],
    ["hidden", "formula=" + x + "+2*(n-1)+floor(n/9)"],
  );
}
for (const s of [
  "formula=n",
  "formula=2*n+1",
  "formula=n^2",
  "initial=12\nnext=prev+digitSum(prev)",
])
  samples.push(["spec", s]);
if (process.argv[2])
  for (const s of JSON.parse(readFileSync(process.argv[2], "utf8"))) samples.push(["human", s]);
const tests = [];
for (const [group, source] of samples) {
  const truth = hypothesis(source, 10);
  for (const count of [2, 4, 6, 8]) {
    const entries = truth.slice(0, count).map((v, i) => ({ value: Number(v), index: i + 1 }));
    const m = infer(entries, count + 1, 10, 20000);
    tests.push({
      group,
      source,
      count,
      covered: m.candidates.has(truth.join(",")),
      submitted: m.confidence >= 0.5,
      correct: m.best?.key === truth.join(","),
      confidence: m.confidence,
    });
  }
}
const config = v02(2),
  hands = [],
  trace = [];
for (let seed = 0; seed < 500; seed++) {
  let x = seed + 2027000;
  const deck = Array.from({ length: 200 }, (_, i) => i % 100);
  for (let i = 199; i > 0; i--) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    const j = Math.floor((x / 4294967296) * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  if (!seed)
    select(
      deck.slice(0, 20),
      { ...config.policy, skipCosts: config.skipCosts },
      20000,
      "Greedy",
      "A",
      (c) => trace.push(c),
    );
  for (const budget of [600, 4000, 20000]) {
    const valid = ["A", "B", "C", "D"].map(
      (g) =>
        !!select(
          deck.slice(0, 20),
          { ...config.policy, skipCosts: config.skipCosts },
          budget,
          "Greedy",
          g,
        ).best,
    );
    hands.push({ seed, budget, valid });
  }
}
console.log(
  JSON.stringify({
    tests,
    hands,
    trace,
    branches: library(10)
      .flat()
      .filter((x) => x.kind === "branch").length,
  }),
);
