import { parseRule, registrationCost, evaluate, RuleError } from "@aporia/sequence";
import type { PlayerView } from "@aporia/game-engine";
import { plan } from "./plan.ts";

export const profiles = {
  Easy: { cap: 600, predict: 0.65, guess: 0.97 },
  Normal: { cap: 4000, predict: 0.6, guess: 0.94 },
  Hard: { cap: 20000, predict: 0.55, guess: 0.9 },
};
export type Difficulty = keyof typeof profiles;
export type Candidate = { source: string; vector: string[]; cost: number; rate: number };
type Rules = PlayerView["public"]["rules"];
export function randomStream(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle<T>(values: T[], random: () => number) {
  for (let i = values.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}

function* sources(
  values: number[],
  difficulty: Difficulty,
  random: () => number,
  inferredStep?: number,
) {
  if (difficulty !== "Easy") yield "formula=prime(n)";
  const starts = shuffle(
    [...new Set(values.filter((x) => Number.isInteger(x) && x >= 0 && x <= 99))],
    random,
  );
  yield "formula=n";
  for (const x of starts) yield `formula=${x}`;
  const steps = shuffle([1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8, -8, 9, -9], random);
  const differences = starts
    .flatMap((x) => starts.map((y) => y - x))
    .filter((d) => d && Math.abs(d) <= 99);
  for (const x of starts) {
    const choices = shuffle([...new Set(differences)], random).slice(0, 3);
    for (const d of [inferredStep, ...choices].filter(
      (d): d is number => d !== undefined && Math.abs(d) <= 99,
    ))
      yield `initial=${x}\nnext=prev+${d}`;
  }
  for (const d of steps) {
    const families = [
      (x: number) => `initial=${x}\nnext=prev+${d}`,
      (x: number) => `formula=${x}+(n-1)*${d}`,
      (x: number) => `formula=${x}+(n-1)^2*${d}`,
    ];
    if (difficulty !== "Easy")
      families.push(
        (x) => `initial=${x}\nnext=prev*${d}`,
        (x) => `initial=${x}\nnext=(prev+${d})%(${x}+1)`,
        (x) => `initial=${x}\nnext=prev+n+${d}`,
      );
    if (difficulty === "Hard")
      families.push(
        (x) => `initial=${x}\nnext=prev+digitSum(prev)`,
        (x) => `initial=${x}\nnext=reverseDigits(prev)+${d}`,
        (x) => `initial=${x}\nnext=prime(n)+${d}`,
        (x) => `initial=${x}\nnext=if isEven(n) then prev+${d} else prev`,
      );
    for (const x of starts) for (const family of shuffle([...families], random)) yield family(x);
  }
}

// Public observations can suggest formulas outside the designer's hand-driven templates.
function* hypotheses(
  values: number[],
  difficulty: Difficulty,
  random: () => number,
  step?: number,
) {
  for (const x of values) {
    if (!Number.isInteger(x) || x < 0 || x > 99) continue;
    if (step !== undefined && Number.isInteger(step) && Math.abs(step) <= 99) {
      yield `initial=${x}\nnext=prev+${step}`;
      yield `formula=${x}+(n-1)*${step}`;
    }
    yield `formula=${x}`;
    if (difficulty !== "Easy") {
      for (const m of shuffle([3, 4, 5, 7, 9, 10], random)) {
        yield `formula=${x}+(n-1)%${m}`;
        yield `formula=${x}-((n-1)%${m})`;
      }
    }
    if (difficulty === "Hard") {
      yield `formula=${x}+digitSum(n)-1`;
      yield `formula=${x}+prime(n)-2`;
    }
  }
  yield* sources(values, difficulty, random, step);
}

/** Attempts, including invalid expressions, count against the decision budget. */
export function* search(
  values: number[],
  difficulty: Difficulty,
  seed: number,
  budget: number,
  rules: Rules,
  step?: number,
  observing = false,
) {
  const seen = new Set<string>();
  const variants = new Set<string>();
  let attempts = 0;
  const generate = observing ? hypotheses : sources;
  for (const source of generate(values, difficulty, randomStream(seed), step)) {
    if (++attempts > budget) break;
    if (seen.has(source)) continue;
    seen.add(source);
    try {
      const ast = parseRule(source);
      const cost = registrationCost(ast, rules);
      const rate = rules.rewardBands.find(([limit]) => cost <= limit)?.[1];
      if (rate === undefined) continue;
      const vector = evaluate(ast, rules.terms);
      const key = rate + ":" + vector.join(",");
      if (variants.has(key)) continue;
      variants.add(key);
      yield { source, cost, rate, vector };
    } catch (error) {
      if (!(error instanceof RuleError)) throw error;
    }
  }
}

export function design(view: PlayerView, difficulty: Difficulty, seed: number, budget: number) {
  const hand = view.self.hand.map((c) => c.value);
  const rules = view.public.rules;
  const top: { score: number; source: string; keep: Set<string> }[] = [];
  for (const candidate of search(hand, difficulty, seed, budget, rules)) {
    if (!hand.some((v) => String(v) === candidate.vector[0])) continue;
    const path = plan(
      candidate.vector.slice(0, rules.limit),
      hand,
      candidate.rate,
      rules.skipCosts,
    );
    const score = path.gain + 0.02 * candidate.cost;
    if (top.length === 3 && score <= top[2].score) continue;
    const keep = new Set<string>();
    path.moves.forEach((move, i) => {
      if (move === "play") {
        const card = view.self.hand.find(
          (c) => !keep.has(c.id) && String(c.value) === candidate.vector[i],
        );
        if (card) keep.add(card.id);
      }
    });
    top.push({ score, source: candidate.source, keep });
    top.sort((a, b) => b.score - a.score);
    if (top.length > 3) top.pop();
  }
  if (!top.length) return;
  const priority = (id: string) => top.reduce((sum, c, i) => sum + (c.keep.has(id) ? 3 - i : 0), 0);
  const exchange = view.self.hand
    .filter((c) => !top[0].keep.has(c.id))
    .sort((a, b) => priority(a.id) - priority(b.id));
  return { source: top[0].source, ids: exchange.slice(0, 5).map((c) => c.id) };
}
