import type { Table } from "./client.ts";
type Event = Table["pub"]["events"][number];
export type Effect =
  | { kind: "normal" | "penalty"; seat: number; value: number }
  | { kind: "exchange" | "elimination"; seat: number }
  | { kind: "deduction"; seat: number; target: number; correct: boolean }
  | { kind: "transfer"; seat: number; target: number; ticks: number };

/** Only public, resolved events carry values. Negative skip costs are never chip transfers. */
export function effects(
  events: Event[],
  before: Table["pub"]["seats"],
  after: Table["pub"]["seats"],
): Effect[] {
  const result: Effect[] = [];
  let revealer: number | undefined,
    pot = 0;
  for (const e of events) {
    if (e.seat === undefined) continue;
    switch (e.type) {
      case "normal":
        revealer = e.seat;
        pot = 0;
        if (e.value !== undefined) result.push({ kind: "normal", seat: e.seat, value: e.value });
        break;
      case "penalty":
        if (e.value !== undefined) result.push({ kind: "penalty", seat: e.seat, value: e.value });
        break;
      case "EXCHANGE":
        result.push({ kind: "exchange", seat: e.seat });
        break;
      case "SCORE":
        if (revealer === e.seat && (e.ticks ?? 0) < 0) pot = -e.ticks!;
        else if (
          revealer !== undefined &&
          e.seat !== revealer &&
          e.ticks &&
          e.ticks > 0 &&
          pot >= e.ticks
        ) {
          result.push({ kind: "transfer", seat: revealer, target: e.seat, ticks: e.ticks });
          pot -= e.ticks;
        }
        break;
      case "GUESS_RULE":
      case "FINAL_GUESS":
        if (e.target !== undefined)
          result.push({ kind: "deduction", seat: e.seat, target: e.target, correct: !!e.correct });
        break;
    }
  }
  for (const s of after)
    if (before[s.id]?.status !== "eliminated" && s.status === "eliminated")
      result.push({ kind: "elimination", seat: s.id });
  return result;
}

/** Reconstruct the most recent settled prediction from public history, including after reconnect. */
export function lastTransfer(events: Event[]) {
  const hit = events.findLastIndex((event) => event.type === "PREDICTION" && event.correct);
  if (hit < 0) return [];
  let start = hit;
  while (start >= 0 && events[start].type !== "normal") start--;
  if (start < 0) return [];
  return effects(events.slice(start, hit + 1), [], []).filter(
    (effect) => effect.kind === "transfer",
  );
}
