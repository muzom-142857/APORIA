import type { PlayerView, Action } from "@aporia/game-engine";
import { library, pathStats, type Entry } from "./library.ts";
import { profiles, type Difficulty } from "./search.ts";
export const styles = [
  "Greedy",
  "Deceptive",
  "Aggressive",
  "Conservative",
  "Inference",
  "Adaptive",
  "Resource",
] as const;
export type Style = (typeof styles)[number];
export type Gate = "A" | "B" | "C" | "D";
type Rules = PlayerView["public"]["rules"];
export function admissible(g: Gate, distinct: number, played: number) {
  return (!(g === "B" || g === "D") || distinct >= 3) && (!(g === "C" || g === "D") || played >= 3);
}
export function select(
  hand: number[],
  rules: Rules,
  budget: number,
  style: Style,
  gate: Gate,
  trace?: (candidate: {
    c: Entry;
    cost: number;
    played: number;
    required: number;
    gain: number;
    retention: number;
    rate: number;
    value: number;
  }) => void,
) {
  const counts = new Uint8Array(100);
  for (const x of hand) counts[x]++;
  const db = library(rules.terms!),
    scratch = new Uint8Array(100);
  let best,
    score = -Infinity,
    visited = 0,
    branches = 0;
  const seen = new Set<string>();
  for (let x = 0; x < 100; x++)
    if (counts[x])
      for (const c of db[x]) {
        if (c.index >= budget) break;
        visited++;
        const cost = c.cost + (c.kind === "branch" ? (rules.branchCost ?? 0) : 0);
        if (cost > rules.maxCost || seen.has(c.key)) continue;
        seen.add(c.key);
        if (c.kind === "branch") branches++;
        scratch.set(counts);
        const { played, required, carry } = pathStats(
          c.values,
          scratch,
          rules.limit!,
          rules.skipCosts.length,
        );
        if (!admissible(gate, c.distinct, played)) continue;
        const rate = rules.rewardBands.find(([max]) => cost <= max)?.[1];
        if (!rate) continue;
        const gain = played * rate - rules.skipCosts.slice(0, required).reduce((a, b) => a + b, 0);
        const retention = hand.length - played - carry * 0.25;
        const value =
          gain -
          {
            Greedy: 0,
            Deceptive: 9,
            Aggressive: 1,
            Conservative: 3,
            Inference: 5,
            Adaptive: 4,
            Resource: 2,
          }[style] *
            c.exposure +
          (style === "Resource" ? 0.65 * retention : 0) -
          (style === "Conservative" ? required : 0);
        trace?.({ c, cost, played, required, gain, retention, rate, value });
        if (value > score) {
          score = value;
          best = { c, cost, played, required, gain, retention, rate };
        }
      }
  return { best, visited, branches, unique: seen.size };
}
export function infer(
  entries: { value?: number; index: number }[],
  next: number,
  terms: number,
  budget: number,
) {
  const obs = entries.filter((e) => e.value !== undefined),
    first = obs.find((e) => e.index === 1);
  const candidates = new Map<string, Entry>();
  let visited = 0;
  if (obs.length) {
    const db = library(terms, true);
    for (const bucket of first ? [db[first.value!]] : db)
      for (const c of bucket) {
        if (c.index >= budget) break;
        visited++;
        if (obs.every((e) => c.values[e.index - 1] === e.value)) candidates.set(c.key, c);
      }
  }
  const votes = new Map<number, number>();
  let best: Entry | undefined,
    total = 0,
    weight = 0;
  for (const c of candidates.values()) {
    const w = 1 / (1 + c.cost);
    if (w > weight) {
      best = c;
      weight = w;
    }
    total += w;
    const n = c.values[next - 1];
    if (n >= 0 && n <= 99) votes.set(n, (votes.get(n) ?? 0) + w);
  }
  const top = [...votes].sort((a, b) => b[1] - a[1])[0];
  const mass = 1 - 1 / (1 + obs.length);
  return {
    best,
    visited,
    candidates,
    observed: obs.length,
    confidence: total ? (mass * weight) / total : 0,
    next: top?.[0],
    prob: top ? (mass * top[1]) / total : 0,
  };
}
export function experimental(
  v: PlayerView,
  difficulty: Difficulty,
  style: Style,
  gate: Gate,
  reset = false,
) {
  const { self: s, public: p } = v,
    legal = s.legalActions,
    series = p.series!,
    me = p.seats[s.id],
    budget = profiles[difficulty].cap;
  const active =
    style === "Adaptive"
      ? series.totals[s.id] < Math.max(...series.totals)
        ? "Aggressive"
        : "Deceptive"
      : style;
  const threshold = {
    Greedy: 0.5,
    Deceptive: 0.56,
    Aggressive: 0.32,
    Conservative: 0.72,
    Inference: 0.42,
    Resource: 0.62,
  }[active];
  const out = (action: Action) => ({ action, visited: 0, slots: 0 });
  if (legal.includes("KEEP")) {
    const worth = (x: number) =>
      s.hand.filter((c) => Math.abs(c.value - x) <= (active === "Resource" ? 2 : 5)).length;
    return out({
      type: "KEEP",
      ids: reset
        ? []
        : s.hand
            .slice()
            .sort((a, b) => worth(b.value) - worth(a.value))
            .slice(0, series.keep)
            .map((c) => c.id),
    });
  }
  if (legal.includes("EXCHANGE") || legal.includes("LOCK_RULE")) {
    const search = select(
      s.hand.map((c) => c.value),
      p.rules,
      budget,
      active,
      gate,
    );
    const best = search.best;
    if (legal.includes("EXCHANGE")) {
      const needed = best?.c.values.slice(0, best.played + best.required) ?? [];
      const ids = s.hand
        .filter((c) => {
          const i = needed.indexOf(c.value);
          if (i < 0) return true;
          needed.splice(i, 1);
          return false;
        })
        .slice(0, 5)
        .map((c) => c.id);
      return { ...out({ type: "EXCHANGE", ids }), visited: search.visited, slots: budget };
    }
    if (!best) throw new Error("NO_DESIGN");
    return {
      ...out({ type: "LOCK_RULE", source: best.c.source }),
      search,
      visited: search.visited,
      slots: budget,
    };
  }
  if (legal.includes("PREDICT") || legal.includes("SUBMIT_FINAL_GUESS")) {
    const final = legal.includes("SUBMIT_FINAL_GUESS");
    const targets = p.seats.filter((t) => (final ? t.id !== s.id : t.id === p.turn));
    const models = targets.map((t) => ({
      id: t.id,
      ...infer(t.entries, t.nextIndex, p.rules.terms!, Math.floor(budget / targets.length)),
    }));
    const model = models.sort((a, b) => b.confidence - a.confidence)[0];
    const action: Action = final
      ? model.best && model.confidence >= Math.max(0.5, threshold) && model.observed >= 2
        ? { type: "SUBMIT_FINAL_GUESS", source: model.best.source, target: model.id }
        : { type: "PASS_FINAL_GUESS" }
      : model.next !== undefined && model.prob >= threshold
        ? { type: "PREDICT", value: model.next }
        : { type: "PASS_PREDICTION" };
    return {
      action,
      model,
      visited: models.reduce((a, b) => a + b.visited, 0),
      slots: Math.floor(budget / targets.length) * targets.length,
    };
  }
  const card = s.hand.find((c) => String(c.value) === s.nextValue);
  if (card && legal.includes("PLAY")) return out({ type: "PLAY", id: card.id });
  if (legal.includes("END_TURN")) return out({ type: "END_TURN" });
  const future = s.rule!.vector.slice(me.nextIndex, p.rules.limit);
  if (
    legal.includes("SKIP") &&
    future.slice(0, me.skipsLeft).some((n) => s.hand.some((c) => String(c.value) === n))
  )
    return out({ type: "SKIP" });
  return out({ type: "END_SEQUENCE" });
}
