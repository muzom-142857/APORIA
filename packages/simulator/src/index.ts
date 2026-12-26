import {
  type Config,
  type PlayerView,
  type Action,
  type Match,
  createMatch,
  playerView,
  reduce,
} from "@aporia/game-engine";
import { decide, profiles, type Difficulty } from "@aporia/bot";

export interface SimulationOptions {
  seed: number;
  seats: number;
  budget?: number;
  first?: number;
  difficulties?: Difficulty[];
  /** Experimental control used by the release balance report. */
  timing?: (ms: number) => void;
  config?: Config;
  deductions?: boolean;
  policy?: (view: PlayerView, difficulty: Difficulty) => Action;
  observe?: (before: Match, after: Match, actor: number, action: Action) => void;
}
// Independent streams for the deal, first seat and each bot's decisions.
function stream(seed: number) {
  let state = Math.imul(seed ^ (seed >>> 16), 0x85ebca6b);
  state = Math.imul(state ^ (state >>> 13), 0xc2b2ae35);
  state = (state ^ (state >>> 16)) >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state;
  };
}
export function simulate({
  seed,
  seats,
  budget = 240,
  first,
  difficulties,
  timing,
  policy,
  observe,
  config,
  deductions = true,
}: SimulationOptions) {
  if (
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff ||
    !Number.isInteger(seats) ||
    seats < 2 ||
    seats > 4
  )
    throw new RangeError("SIM_SETUP");
  if (!Number.isSafeInteger(budget) || budget < 0) throw new RangeError("BOT_BUDGET");
  const rotation = stream(seed ^ 0x51c84d1b)() % 3;
  const levels =
    difficulties ??
    Array.from(
      { length: seats },
      (_, i) => (["Easy", "Normal", "Hard"] as const)[(i + rotation) % 3],
    );
  if (levels.length !== seats || levels.some((d) => !Object.hasOwn(profiles, d)))
    throw new RangeError("SIM_DIFFICULTY");
  const dealRandom = stream(seed ^ 0x6a09e667);
  const values = Array.from({ length: 200 }, (_, i) => i % 100);
  for (let i = values.length - 1; i > 0; i--) {
    const j = Math.floor((dealRandom() / 0x100000000) * (i + 1));
    [values[i], values[j]] = [values[j], values[i]];
  }
  const deck = values.map((value, i) => ({ id: `sim-${i}`, value }));
  const firstSeat = first ?? Math.floor((stream(seed ^ 0xbb67ae85)() / 0x100000000) * seats);
  const orders = Array.from({ length: (config?.series?.sets ?? 1) - 1 }, () => {
    const ids = deck.map((_, i) => i);
    for (let i = 199; i > 0; i--) {
      const j = dealRandom() % (i + 1);
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    return ids;
  });
  let match = createMatch(deck, seats, firstSeat, 0, config, orders);
  let botMs = 0;

  const botRandom = levels.map((_, i) => stream(seed ^ Math.imul(i + 1, 0x85ebca6b)));
  let cursor = firstSeat;
  while (!match.result) {
    if (match.revision >= 1024) throw new Error("SIM_COMMAND_LIMIT");
    let applied = false;
    for (let offset = 0; offset < seats; offset++) {
      const actor = (cursor + offset) % seats;
      const view = playerView(match, actor);
      if (!deductions)
        view.self.legalActions = view.self.legalActions.filter(
          (a) => a !== "GUESS_RULE" && a !== "SUBMIT_FINAL_GUESS",
        );
      if (!view.self.legalActions.some((a) => a !== "RESIGN")) continue;
      const start = performance.now();
      const decision = policy
        ? { token: view.public.token, action: policy(view, levels[actor]) }
        : decide(view, {
            difficulty: levels[actor],
            seed: botRandom[actor](),
            budget,
          });
      botMs += performance.now() - start;
      if (!decision.action) continue;
      const before = match;
      match = reduce(
        match,
        { actor, token: decision.token, action: decision.action },
        match.revision + 1,
      ).state;
      observe?.(before, match, actor, decision.action);
      cursor = (actor + 1) % seats;
      applied = true;
      break;
    }
    if (!applied) throw new Error("SIM_NO_LEGAL_ACTION");
  }
  timing?.(botMs);
  return {
    seed,
    seats,
    first: firstSeat,
    rulesetVersion: match.rulesetVersion,
    commands: match.revision,
    history: match.series?.history,
    metrics: {
      correct: match.events.filter((e) => e.correct && e.type.includes("GUESS")).length,
      predictions: match.events.filter((e) => e.type === "PREDICTION").length,
      hits: match.events.filter((e) => e.type === "PREDICTION" && e.correct).length,
      reveals: match.events.filter((e) => e.type === "normal" || e.type === "penalty").length,
      skips: match.events.filter((e) => e.type === "SKIP").length,
      stolen: match.events.reduce(
        (n, e, i) =>
          n +
          (e.type === "SCORE" && e.ticks! < 0 && match.events[i + 1]?.type !== "SKIP"
            ? -e.ticks!
            : 0),
        0,
      ),
      positive: match.events.reduce((n, e) => n + Math.max(0, e.ticks ?? 0), 0),
    },

    winners: match.result.winners,
    reason: match.result.reason,
    guesses: match.events.filter((e) => e.type === "GUESS_RULE" || e.type === "FINAL_GUESS").length,
    players: match.seats.map((s, id) => ({
      id,
      difficulty: levels[id],
      scoreTicks: s.scoreTicks,
      hits: s.hits,
      misses: s.misses,
      reveals: s.normalReveals,
      penalties: s.penaltyReveals,
      skips: s.skipUsed,
      exchanged: s.exchanged,
    })),
  };
}
export type Report = ReturnType<typeof simulate>;
export function csv(reports: Report[]) {
  const rows = [
    "seed,seats,first,rulesetVersion,commands,reason,guesses,seat,difficulty,winner,scoreTicks,hits,misses,reveals,penalties,skips,exchanged",
  ];
  for (const r of reports)
    for (const p of r.players)
      rows.push(
        [
          r.seed,
          r.seats,
          r.first,
          r.rulesetVersion,
          r.commands,
          r.reason,
          r.guesses,
          p.id,
          p.difficulty,
          Number(r.winners.includes(p.id)),
          p.scoreTicks,
          p.hits,
          p.misses,
          p.reveals,
          p.penalties,
          p.skips,
          p.exchanged,
        ].join(","),
      );
  return rows.join("\n");
}
