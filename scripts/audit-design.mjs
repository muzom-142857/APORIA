import { createMatch, playerView, v02 } from "../packages/game-engine/src/index.ts";
import { search, randomStream } from "../packages/bot/src/search.ts";
import { plan } from "../packages/bot/src/plan.ts";
import { select } from "../packages/bot/src/lab.ts";
const rows = [];
for (let seed = 0; seed < 500; seed++) {
  const rand = randomStream(20270101 + seed);
  const deck = Array.from({ length: 200 }, (_, i) => ({ id: String(i), value: i % 100 }));
  for (let i = 199; i > 0; i--) {
    const k = Math.floor(rand() * (i + 1));
    [deck[i], deck[k]] = [deck[k], deck[i]];
  }
  const v = playerView(createMatch(deck, 2, 0, 0, v02(2)), 0);
  const hand = v.self.hand.map((c) => c.value),
    rules = v.public.rules;
  for (const budget of [32, 600]) {
    const best = {};
    for (const c of search(hand, "Hard", seed, budget, rules)) {
      if (!hand.includes(Number(c.vector[0]))) continue;
      const group = new Set(c.vector).size === 1 ? "constant" : "varying";
      const path = plan(c.vector.slice(0, 8), hand, c.rate, rules.skipCosts);
      const score = path.gain + c.cost * 0.02;
      if (!best[group] || best[group].score < score)
        best[group] = { score, gain: path.gain, rate: c.rate, cost: c.cost, source: c.source };
    }
    rows.push({ seed, budget, best });
  }
  const { best } = select(hand, rules, 600, "Greedy", "A");
  rows.push({
    seed,
    budget: "lab600",
    constant: new Set(best.c.values).size === 1,
    gain: best.gain,
    source: best.c.source,
  });
}
console.log(JSON.stringify(rows));
