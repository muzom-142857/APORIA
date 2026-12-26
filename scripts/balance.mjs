// Each deal and bot seed is shared across first seats and both deduction conditions.
import { simulate } from "../packages/simulator/src/index.ts";
const rows = [];
for (const seats of [2, 3, 4]) {
  for (let deal = 0; deal < 336 / seats; deal++) {
    const seed = 20261226 + seats * 1000 + deal;
    for (let first = 0; first < seats; first++)
      for (const deductions of [true, false]) {
        const r = simulate({ seats, first, seed, deductions, budget: 240 });
        rows.push({ deductions, ...r });
      }
  }
}
console.log(JSON.stringify(rows));
