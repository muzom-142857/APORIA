import { type commit, defaultPolicy } from "@aporia/sequence";
export interface Card {
  id: string;
  value: number;
}
export type Phase =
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
export type Config = typeof defaults;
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
  config = defaults,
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
  requireGame((m.phase === "FINISHED") === Boolean(m.result) &&
    (m.phase === "FINISHED") === (m.deadline === null), "PHASE_INVARIANT");
  if (m.phase === "PREDICT_WINDOW") {
    requireGame(m.seats[m.turn].hand.some(c => c.id === m.pending) &&
      m.seats[m.turn].status === "active", "PENDING_INVARIANT");
  } else requireGame(m.pending === null && Object.keys(m.predictions).length === 0, "PENDING_INVARIANT");
  for (const seat of m.seats)
    requireGame(
      Number.isSafeInteger(seat.scoreTicks) &&
        seat.nextIndex === seat.entries.length + 1 &&
        seat.nextIndex <= 24 &&
        seat.skipUsed === seat.entries.filter((e) => e.kind === "skip").length &&
        seat.normalReveals === seat.entries.filter((e) => e.kind === "normal").length &&
        seat.penaltyReveals === seat.entries.filter((e) => e.kind === "penalty").length &&
        seat.entries.every((e, i) => e.index === i + 1 &&
          (e.kind === "skip" ? e.card === undefined : e.card && String(e.card.value) === seat.rule?.vector[i])) &&
        seat.hand.length + seat.normalReveals + seat.penaltyReveals === 20 &&
        seat.skipUsed <= m.config.skipCosts.length,
      "SEAT_INVARIANT",
    );
}
