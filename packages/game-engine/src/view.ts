import { type Action, type Match, requireGame } from "./model.ts";

function actions(m: Match, i: number): Action["type"][] {
  const s = m.seats[i],
    result: Action["type"][] = [];
  if (s.status === "eliminated" || m.phase === "FINISHED") return result;
  result.push("RESIGN");
  switch (m.phase) {
    case "KEEP":
      if (!(i in m.series!.keeps)) result.push("KEEP");
      break;
    case "EXCHANGE":
      if (!s.exchangeDone) result.push("EXCHANGE", "FINISH_EXCHANGE");
      break;
    case "RULE_BUILD":
      if (!s.rule) result.push("LOCK_RULE");
      break;
    case "TURN_DECIDE":
      if (i === m.turn) {
        if (s.hand.some((c) => String(c.value) === s.rule?.vector[s.nextIndex - 1]))
          result.push("PLAY");
        if (m.series) result.push("FORFEIT_SET");
        if (m.series?.played) result.push("END_TURN");
        else if (s.skipUsed < m.config.skipCosts.length) result.push("SKIP");
        result.push("END_SEQUENCE");
      }
      if (!m.series) result.push("GUESS_RULE");
      break;
    case "PREDICT_WINDOW":
      if (i !== m.turn && s.status === "active" && !(i in m.predictions))
        result.push("PREDICT", "PASS_PREDICTION");
      if (!m.series) result.push("GUESS_RULE");
      break;
    case "FINAL_DEDUCTION":
      if (!(i in m.finals)) result.push("SUBMIT_FINAL_GUESS", "PASS_FINAL_GUESS");
      break;
  }
  return result;
}
function ruleView(s: Match["seats"][number]) {
  return (
    s.rule && {
      source: s.rule.source,
      vector: [...s.rule.vector],
      cost: s.rule.cost,
      rate: s.rule.rate,
      astVersion: s.rule.astVersion,
    }
  );
}
export function playerView(m: Match, i: number) {
  requireGame(Number.isInteger(i) && m.seats[i]);
  const own = m.seats[i],
    guess = m.finals[i];
  return {
    public: {
      series: m.series
        ? {
            ...m.config.series!,
            number: m.series.number,
            round: m.series.round,
            played: m.series.played,
            choice: m.series.choice,
            totals: [...m.series.totals],
            first: m.first,
            history: structuredClone(
              m.series.history.map(({ first, round, ranking, scores, points, hits, correct }) => ({
                first,
                round,
                ranking,
                scores,
                points,
                hits,
                correct,
              })),
            ),
          }
        : undefined,
      rulesetVersion: m.rulesetVersion,
      rules: {
        terms: m.config.policy.terms,
        limit: m.config.policy.limit,
        branchCost: m.config.policy.branchCost,
        maxCost: m.config.policy.maxCost,
        rewardBands: m.config.policy.rewardBands.map(([limit, rate]) => [limit, rate] as const),
        skipCosts: [...m.config.skipCosts],
        stealMultiplier: m.config.stealMultiplier,
      },
      phase: m.phase,
      token: m.token,
      revision: m.revision,
      eventSeq: m.events.length,
      deadline: m.deadline,
      turn: ["PREDICT_WINDOW", "TURN_DECIDE"].includes(m.phase) ? m.turn : null,
      seats: m.seats.map((s, id) => ({
        id,
        status: s.status,
        handCount: s.hand.length,
        scoreTicks: s.scoreTicks,
        exchanged: s.exchanged,
        exchangeDone: s.exchangeDone,
        locked: !!s.rule,
        nextIndex: s.nextIndex,
        skipsLeft: m.config.skipCosts.length - s.skipUsed,
        hits: s.hits,
        misses: s.misses,
        normalReveals: s.normalReveals,
        penaltyReveals: s.penaltyReveals,
        submitted:
          m.phase === "KEEP" ? id in m.series!.keeps : id in m.predictions || id in m.finals,
        entries: s.entries.map((e) => ({
          index: e.index,
          kind: e.kind,
          ...(e.card ? { value: e.card.value } : {}),
        })),
        ...(m.result ? { rule: ruleView(s) } : {}),
      })),
      events: m.events.map((e) => ({
        seq: e.seq,
        type: e.type,
        seat: e.seat,
        target: e.target,
        correct: e.correct,
        ticks: e.ticks,
        value: e.value,
        index: e.index,
      })),
      result: m.result && {
        reason: m.result.reason,
        winners: [...m.result.winners],
        ranking: m.result.ranking.map((group) => [...group]),
      },
    },
    self: {
      id: i,
      exchangeUsed: own.exchangeUsed,
      hand: own.hand.map((c) => ({ id: c.id, value: c.value })),
      rule: ruleView(own),
      nextValue:
        own.nextIndex > (m.config.policy.limit ?? 23)
          ? undefined
          : own.rule?.vector[own.nextIndex - 1],
      legalActions: actions(m, i),
      prediction: m.predictions[i],
      finalGuess: guess && { target: guess.target, source: guess.source },
    },
  };
}

export type PlayerView = ReturnType<typeof playerView>;
