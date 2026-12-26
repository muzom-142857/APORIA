import { v02 } from "../packages/game-engine/src/model.ts";
import { simulate } from "../packages/simulator/src/index.ts";
import { writeFileSync } from "node:fs";
export const cases = [
  "swap",
  "legacy",
  "default",
  "round8",
  "round10",
  "fixed",
  "round",
  "loser",
  "bonus",
  "reset",
  "cost8",
  "cost12",
  "branch1",
  "branch2",
  "risk1",
  "risk3",
  "winner",
  "bands",
];
const variant = process.argv[2];
if (cases.includes(variant)) {
  const rows = [];
  for (const seats of [2, 3, 4]) {
    const config = v02(seats);
    const c = config.series;
    if (variant === "round8" || variant === "round10") c.rounds = Number(variant.slice(5));
    if (["round", "fixed", "loser"].includes(variant)) c.start = variant;
    if (variant === "bonus") c.bonus = 0.5;
    if (variant === "reset") c.keep = 0;
    if (variant.startsWith("cost")) config.policy.maxCost = Number(variant.slice(4));
    if (variant.startsWith("branch")) config.policy.branchCost = Number(variant.at(-1));
    if (variant.startsWith("risk")) {
      c.success = Number(variant.at(-1));
      c.failure = -c.success;
    }
    if (variant === "winner") c.ranks = c.ranks.map((v, i) => (i ? 0 : v));
    if (variant === "bands")
      config.policy.rewardBands = [
        [2, 4],
        [4, 4],
        [7, 3],
        [10, 3],
      ];
    for (let i = 0; i < 168; i++) {
      const seed = 20261227 + seats * 1000 + Math.floor(i / seats);
      const first = variant === "swap" ? 0 : i % seats;
      const difficulties =
        variant === "swap"
          ? Array.from(
              { length: seats },
              (_, k) => ["Easy", "Normal", "Hard"][(((k + (i % seats)) % seats) + seed) % 3],
            )
          : undefined;
      const start = performance.now();
      let botMs = 0;
      const result = simulate({
        difficulties,
        timing: (ms) => (botMs = ms),
        seats,
        first,
        seed,
        budget: 32,
        config: variant === "legacy" ? undefined : config,
      });
      rows.push({ ...result, botMs, elapsed: performance.now() - start });
    }
  }
  writeFileSync((process.env.OUT ?? "/tmp") + "/" + variant + ".json", JSON.stringify(rows));
}
