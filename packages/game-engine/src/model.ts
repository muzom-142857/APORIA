import { type commit, defaultPolicy } from "@aporia/sequence";
export interface Card {
  id: string;
  value: number;
}
export type Phase =
  | "KEEP"
  | "EXCHANGE"
  | "RULE_BUILD"
  | "TURN_DECIDE"
  | "PREDICT_WINDOW"
  | "FINAL_DEDUCTION"
  | "FINISHED";
export const defaults = {
  version: "0.1.0",
  policy: defaultPolicy,
  skipCosts: [2, 4, 6],
  stealMultiplier: 2,
  durations: {
    EXCHANGE: 120000,
    RULE_BUILD: 240000,
    TURN_DECIDE: 30000,
    PREDICT_WINDOW: 15000,
    FINAL_DEDUCTION: 60000,
  },
};
export type Config = typeof defaults & {
  series?: Series;
  policy: typeof defaultPolicy & { terms?: number; branchCost?: number; limit?: number };
};
export type Series = {
  sets: number;
  rounds: number;
  maxPlay: number;
  keep: number;
  success: number;
  failure: number;
  ranks: number[];
  start: "rotate" | "loser" | "round" | "fixed";
  bonus: number;
  keepMs: number;
};
export function v02(count: number, options: Partial<Series> = {}): Config {
  const ranks = [
    [2, 0],
    [3, 1, 0],
    [4, 2, 1, 0],
  ][count - 2];
  return {
    ...defaults,
    version: "0.2.0",
    skipCosts: [1, 3],
    policy: { ...defaultPolicy, maxCost: 10, terms: 10, limit: 8, branchCost: 0 },
    series: {
      sets: count === 3 ? 3 : 4,
      rounds: 6,
      maxPlay: 2,
      keep: 10,
      success: 2,
      failure: -2,
      ranks,
      start: "rotate",
      bonus: 0,
      keepMs: 60000,
      ...options,
    },
  };
}
/** EXPERIMENTAL: table D, cost cap 10, unchanged registration and series rules. */
export function v03(count: number): Config {
  const base = v02(count);
  return { ...base, version: "0.3.0", policy: { ...base.policy, rewardBands: [[10, 4]] } };
}
export type Summary = {
  first: number;
  round: number;
  ranking: number[][];
  scores: number[];
  points: number[];
  hits: number[];
  correct: boolean[];
  costs: number[];
  types: string[];
  kept: number[];
};
export interface Progress {
  number: number;
  round: number;
  played: number;
  queue: number[];
  keeps: Record<number, string[]>;
  forfeit: number[];
  history: Summary[];
  totals: number[];
  orders: number[][];
  choice?: number;
  starter?: number;
}

export interface Entry {
  index: number;
  kind: "normal" | "penalty" | "skip";
  card?: Card;
}
export interface Seat {
  status: "active" | "ended" | "eliminated";
  hand: Card[];
  exchangeUsed: number;
  exchanged: number;
  exchangeDone: boolean;
  rule: ReturnType<typeof commit> | null;
  lockedAt: number | null;
  nextIndex: number;
  scoreTicks: number;
  skipUsed: number;
  hits: number;
  misses: number;
  normalReveals: number;
  penaltyReveals: number;
  entries: Entry[];
}
export type Declaration = { target: number; source: string; correct: boolean };
export interface Event {
  seq: number;
  type: string;
  seat?: number;
  target?: number;
  correct?: boolean;
  ticks?: number;
  value?: number;
  index?: number;
}
export interface Match {
  series?: Progress;
  config: Config;
  rulesetVersion: string;
  deck: Card[];
  discard: Card[];
  seats: Seat[];
  first: number;
  turn: number;
  phase: Phase;
  token: number;
  revision: number;
  deadline: number | null;
  pending: string | null;
  predictions: Record<number, number | null>;
  finals: Record<number, Declaration | null>;
  events: Event[];
  result: null | {
    winners: number[];
    ranking: number[][];
    reason: "survivor" | "deduction" | "score";
  };
}
export type Action =
  | { type: "KEEP"; ids: string[]; starter?: number }
  | { type: "END_TURN" | "FORFEIT_SET" }
  | { type: "EXCHANGE"; ids: string[] }
  | { type: "LOCK_RULE"; source: string }
  | { type: "PLAY"; id: string }
  | { type: "PREDICT"; value: number }
  | { type: "GUESS_RULE" | "SUBMIT_FINAL_GUESS"; target: number; source: string }
  | {
      type:
        | "FINISH_EXCHANGE"
        | "SKIP"
        | "END_SEQUENCE"
        | "PASS_PREDICTION"
        | "PASS_FINAL_GUESS"
        | "RESIGN";
    };
export type Command =
  | { token: number; actor: number; action: Action }
  | { token: number; actor: null; action: { type: "TIMEOUT" } };
export class DomainError extends Error {
  readonly code: string;
  constructor(code: string) {
    super(code);
    this.code = code;
  }
}
export function requireGame(condition: unknown, code = "ILLEGAL_ACTION"): asserts condition {
  if (!condition) throw new DomainError(code);
}
export function createMatch(
  deck: Card[],
  count: number,
  first: number,
  now: number,
  config: Config = defaults,
  orders: number[][] = [],
): Match {
  requireGame(
    Number.isInteger(count) &&
      count >= 2 &&
      count <= 4 &&
      Number.isInteger(first) &&
      first >= 0 &&
      first < count,
  );
  requireGame(
    deck.length === 200 &&
      new Set(deck.map((c) => c.id)).size === 200 &&
      deck.every(
        (c) =>
          typeof c.id === "string" &&
          c.id.length > 0 &&
          Number.isInteger(c.value) &&
          c.value >= 0 &&
          c.value < 100,
      ),
  );
  const counts = Array<number>(100).fill(0);
  for (const card of deck) counts[card.value]++;
  requireGame(counts.every((n) => n === 2));
  requireGame(
    Number.isSafeInteger(now) &&
      Object.values(config.durations).every((n) => Number.isSafeInteger(n) && n > 0),
  );
  requireGame(
    config.skipCosts.length <= 3 &&
      config.skipCosts.every((n) => Number.isSafeInteger(n) && n >= 0) &&
      Number.isSafeInteger(config.stealMultiplier) &&
      config.stealMultiplier >= 0,
  );
  const cfg = config.series;
  requireGame(
    cfg ? config.version === "0.2.0" || config.version === "0.3.0" : config.version === "0.1.0",
  );
  if (cfg) {
    requireGame(
      orders.length < cfg.sets &&
        orders.every(
          (order) =>
            order.length === 200 &&
            new Set(order).size === 200 &&
            order.every((i) => Number.isInteger(i) && i >= 0 && i < 200),
        ),
    );
    const { terms = 0, limit = 0, branchCost = 0, maxCost } = config.policy;
    requireGame(
      [
        cfg.sets,
        cfg.rounds,
        cfg.maxPlay,
        cfg.keep,
        cfg.success,
        cfg.failure,
        cfg.keepMs,
        terms,
        limit,
        branchCost,
        maxCost,
        ...cfg.ranks,
      ].every((n) => Number.isSafeInteger(n) && Math.abs(n) <= 600000) &&
        cfg.sets >= 1 &&
        cfg.sets <= 12 &&
        cfg.rounds >= 1 &&
        cfg.rounds <= 23 &&
        cfg.maxPlay >= 1 &&
        cfg.maxPlay <= 2 &&
        cfg.keep >= 0 &&
        cfg.keep <= 10 &&
        cfg.keepMs > 0 &&
        cfg.ranks.length === count &&
        cfg.ranks.every((n) => n >= 0) &&
        [0, 0.5].includes(cfg.bonus) &&
        ["rotate", "round", "loser", "fixed"].includes(cfg.start) &&
        limit >= 1 &&
        terms >= limit + 2 &&
        terms <= 23 &&
        [8, 10, 12].includes(maxCost) &&
        [0, 1, 2].includes(branchCost) &&
        config.policy.rewardBands.every(
          ([n, r]) => Number.isInteger(n) && Number.isSafeInteger(r) && r > 0 && r < 1000,
        ),
    );
  }
  const pile = structuredClone(deck);
  const seats: Seat[] = Array.from({ length: count }, () => ({
    hand: pile.splice(0, 20),
    status: "active",
    exchangeUsed: 0,
    exchanged: 0,
    exchangeDone: false,
    rule: null,
    lockedAt: null,
    nextIndex: 1,
    scoreTicks: 0,
    skipUsed: 0,
    hits: 0,
    misses: 0,
    normalReveals: 0,
    penaltyReveals: 0,
    entries: [],
  }));
  return {
    ...(cfg
      ? {
          series: {
            number: 1,
            round: 1,
            played: 0,
            queue: [],
            keeps: {},
            forfeit: [],
            history: [],
            totals: seats.map(() => 0),
            orders: structuredClone(orders),
          },
        }
      : {}),
    config: structuredClone(config),
    rulesetVersion: config.version,
    deck: pile,
    discard: [],
    seats,
    first,
    turn: first,
    phase: "EXCHANGE",
    token: 1,
    revision: 0,
    deadline: now + config.durations.EXCHANGE,
    pending: null,
    predictions: {},
    finals: {},
    events: [],
    result: null,
  };
}
export function validateInvariant(m: Match) {
  const cards = [
    ...m.deck,
    ...m.discard,
    ...m.seats.flatMap((s) => [...s.hand, ...s.entries.flatMap((e) => (e.card ? [e.card] : []))]),
  ];
  requireGame(
    cards.length === 200 && new Set(cards.map((c) => c.id)).size === 200,
    "CARD_INVARIANT",
  );
  requireGame(
    (m.phase === "FINISHED") === Boolean(m.result) &&
      (m.phase === "FINISHED") === (m.deadline === null),
    "PHASE_INVARIANT",
  );
  if (m.phase === "PREDICT_WINDOW") {
    requireGame(
      m.seats[m.turn].hand.some((c) => c.id === m.pending) && m.seats[m.turn].status === "active",
      "PENDING_INVARIANT",
    );
  } else
    requireGame(m.pending === null && Object.keys(m.predictions).length === 0, "PENDING_INVARIANT");
  for (const seat of m.seats)
    requireGame(
      Number.isSafeInteger(seat.scoreTicks) &&
        seat.nextIndex === seat.entries.length + 1 &&
        seat.nextIndex <= (m.config.policy.limit ?? 23) + 1 &&
        seat.skipUsed === seat.entries.filter((e) => e.kind === "skip").length &&
        seat.normalReveals === seat.entries.filter((e) => e.kind === "normal").length &&
        seat.penaltyReveals === seat.entries.filter((e) => e.kind === "penalty").length &&
        seat.entries.every(
          (e, i) =>
            e.index === i + 1 &&
            (e.kind === "skip"
              ? e.card === undefined
              : e.card && String(e.card.value) === seat.rule?.vector[i]),
        ) &&
        seat.hand.length + seat.normalReveals + seat.penaltyReveals === 20 &&
        seat.skipUsed <= m.config.skipCosts.length,
      "SEAT_INVARIANT",
    );
}
