import type { Action, PlayerView } from "@aporia/game-engine";
import { design, profiles, search, type Difficulty } from "./search.ts";
import { plan } from "./plan.ts";
export { profiles, type Difficulty };
export interface Options {
  difficulty: Difficulty;
  seed: number;
  budget?: number;
}
export interface Decision {
  token: number;
  action: Action | null;
}

export function fallback(view: PlayerView): Action | null {
  const legal = view.self.legalActions;
  if (legal.includes("KEEP")) return { type: "KEEP", ids: [] };
  if (legal.includes("END_TURN")) return { type: "END_TURN" };
  if (legal.includes("FINISH_EXCHANGE")) return { type: "FINISH_EXCHANGE" };
  if (legal.includes("LOCK_RULE"))
    return {
      type: "LOCK_RULE",
      source: `formula=${Math.min(...view.self.hand.map((c) => c.value))}`,
    };
  if (legal.includes("PASS_PREDICTION")) return { type: "PASS_PREDICTION" };
  if (legal.includes("PASS_FINAL_GUESS")) return { type: "PASS_FINAL_GUESS" };
  if (legal.includes("END_SEQUENCE")) return { type: "END_SEQUENCE" };
  return null;
}

function infer(view: PlayerView, id: number, options: Options, budget: number) {
  const seat = view.public.seats[id];
  const observations = seat.entries.flatMap((e) =>
    e.value === undefined ? [] : [{ index: e.index, value: e.value }],
  );
  if (!observations.length) return;
  const [a, b] = observations;
  const step = b ? (b.value - a.value) / (b.index - a.index) : undefined;
  const starts =
    a.index === 1
      ? [a.value]
      : [
          a.value,
          a.value - (a.index - 1) * (step ?? 1),
          ...Array.from({ length: 15 }, (_, i) => a.value + i - 7),
        ];
  // Only the reward immediately following a public normal reveal identifies its band.
  const events = view.public.events;
  const reveal = events.findIndex((e) => e.type === "normal" && e.seat === id);
  const scoreEvent = reveal >= 0 ? events[reveal + 1] : undefined;
  const rate =
    scoreEvent?.type === "SCORE" && scoreEvent.seat === id
      ? (scoreEvent.ticks ?? 0) / 6
      : undefined;
  const vectors = new Map<string, { source: string; weight: number }>();
  const numbers = new Map<number, number>();
  let total = 0;
  for (const c of search(
    starts,
    options.difficulty,
    options.seed ^ Math.imul(id + 1, 1103515245),
    budget,
    view.public.rules,
    step,
    true,
  )) {
    if (rate !== undefined && rate !== c.rate) continue;
    if (observations.some((e) => String(e.value) !== c.vector[e.index - 1])) continue;
    const weight = 1 / (1 + c.cost);
    const key = c.vector.join(",");
    const prev = vectors.get(key);
    vectors.set(key, { source: prev?.source ?? c.source, weight: (prev?.weight ?? 0) + weight });
    const next = Number(c.vector[seat.nextIndex - 1]);
    if (Number.isInteger(next) && next >= 0 && next <= 99)
      numbers.set(next, (numbers.get(next) ?? 0) + weight);
    total += weight;
  }
  if (!total) return;
  const knownMass = 1 - Math.max(0.1, 0.3 / Math.sqrt(observations.length));
  const rule = [...vectors.values()].sort((x, y) => y.weight - x.weight)[0];
  const number = [...numbers].sort((x, y) => y[1] - x[1])[0];
  return {
    source: rule.source,
    ruleP: (knownMass * rule.weight) / total,
    next: number?.[0],
    nextP: number ? (knownMass * number[1]) / total : 0,
    rate: rate ?? 3,
  };
}

export function decide(view: PlayerView, options: Options): Decision {
  const profile = profiles[options.difficulty];
  const requested = options.budget ?? profile.cap;
  if (!Number.isSafeInteger(requested) || requested < 0) throw new RangeError("BOT_BUDGET");
  const budget = Math.min(requested, profile.cap);
  const token = view.public.token;
  const legal = view.self.legalActions;
  const safe = () => ({ token, action: fallback(view) });
  const series = view.public.series;
  if (series && legal.includes("KEEP")) {
    const hand = view.self.hand;
    const value = (n: number) => hand.filter((c) => Math.abs(c.value - n) <= 4).length;
    return {
      token,
      action: {
        type: "KEEP",
        ids: [...hand]
          .sort((a, b) => value(b.value) - value(a.value))
          .slice(0, series.keep)
          .map((c) => c.id),
        starter: series.choice === view.self.id ? view.self.id : undefined,
      },
    };
  }
  if (!budget || !legal.length) return safe();
  if (legal.includes("EXCHANGE") || legal.includes("LOCK_RULE")) {
    const best = design(view, options.difficulty, options.seed, budget);
    if (!best) return safe();
    if (legal.includes("LOCK_RULE"))
      return { token, action: { type: "LOCK_RULE", source: best.source } };
    const ids = best.ids;
    return ids.length ? { token, action: { type: "EXCHANGE", ids } } : safe();
  }
  const self = view.public.seats[view.self.id];
  const targets = view.public.seats.filter((s) => s.id !== self.id && s.status !== "eliminated");
  const assessExposure =
    legal.includes("PLAY") && self.normalReveals >= 2 && targets.some((t) => t.status === "active");
  const perTarget = Math.floor(budget / Math.max(1, targets.length + Number(assessExposure)));
  const contenders = targets.map((s) => ({ s, model: infer(view, s.id, options, perTarget) }));
  const final = legal.includes("SUBMIT_FINAL_GUESS");
  if (final || legal.includes("GUESS_RULE")) {
    const best = contenders
      .filter(({ s, model }) => {
        if (!model || s.entries.filter((e) => e.value !== undefined).length < 2) return false;
        const deficit = (s.scoreTicks - self.scoreTicks) / 6;
        const threshold = profile.guess - (deficit > 0 ? Math.min(0.2, 0.08 + deficit * 0.008) : 0);
        if (series && final) {
          const behind = series.totals[view.self.id] < Math.max(...series.totals);
          const risk = behind && series.number === series.sets ? 0.1 : 0;
          return (
            model.ruleP >=
            Math.max(-series.failure / (series.success - series.failure), threshold - risk)
          );
        }
        return deficit > 0 && model.ruleP >= threshold;
      })
      .sort((a, b) => b.s.scoreTicks - a.s.scoreTicks)[0];
    if (best?.model)
      return {
        token,
        action: {
          type: final ? "SUBMIT_FINAL_GUESS" : "GUESS_RULE",
          target: best.s.id,
          source: best.model.source,
        },
      };
  }
  if (legal.includes("PREDICT")) {
    const model = contenders.find(({ s }) => s.id === view.public.turn)?.model;
    if (model && model.next !== undefined && model.nextP >= profile.predict) {
      const competitors = view.public.seats.filter(
        (s) => s.status === "active" && s.id !== view.public.turn,
      ).length;
      const prize =
        (series?.first === view.self.id ? series.bonus * model.rate : 0) +
        (model.rate * view.public.rules.stealMultiplier) / Math.max(1, competitors);
      const held = view.self.hand.some((c) => String(c.value) === view.self.nextValue);
      const costs = view.public.rules.skipCosts;
      const penalty = held
        ? (view.self.rule?.rate ?? 5)
        : (costs[costs.length - self.skipsLeft] ?? 6);
      if (model.nextP * prize > (1 - model.nextP) * penalty)
        return { token, action: { type: "PREDICT", value: model.next } };
    }
    return safe();
  }
  if (legal.includes("END_SEQUENCE") && view.self.rule) {
    const costs = view.public.rules.skipCosts;
    const path = plan(
      view.self.rule.vector.slice(0, view.public.rules.limit),
      view.self.hand.map((c) => c.value),
      view.self.rule.rate,
      costs,
      self.nextIndex - 1,
      costs.length - self.skipsLeft,
    );
    const card = view.self.hand.find((c) => String(c.value) === view.self.nextValue);
    if (path.moves[0] === "play" && card) {
      if (assessExposure) {
        const visible = infer(view, self.id, options, perTarget);
        if (visible?.next === card.value && visible.nextP >= profile.predict) {
          const opponents = targets.filter((t) => t.status === "active").length;
          const hitRisk = 1 - (1 - visible.nextP) ** opponents;
          const adjusted =
            path.gain - hitRisk * view.self.rule.rate * view.public.rules.stealMultiplier;
          if (legal.includes("SKIP")) {
            const used = costs.length - self.skipsLeft;
            const after = plan(
              view.self.rule.vector.slice(0, view.public.rules.limit),
              view.self.hand.map((c) => c.value),
              view.self.rule.rate,
              costs,
              self.nextIndex,
              used + 1,
            );
            if (after.gain - costs[used] > Math.max(0, adjusted))
              return { token, action: { type: "SKIP" } };
          }
          if (adjusted <= 0) return { token, action: { type: "END_SEQUENCE" } };
        }
      }
      return { token, action: { type: "PLAY", id: card.id } };
    }
    if (path.moves[0] === "skip" && legal.includes("SKIP"))
      return { token, action: { type: "SKIP" } };
  }
  return safe();
}
