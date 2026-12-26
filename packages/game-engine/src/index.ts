import { commit, hypothesis, equivalent } from "@aporia/sequence";
import {
  type Command,
  type Event,
  type Match,
  type Phase,
  type Seat,
  requireGame,
  validateInvariant,
} from "./model.ts";
export * from "./model.ts";
export { type PlayerView, playerView } from "./view.ts";

const indices = (m: Match) => m.seats.map((_, i) => i);
const alive = (m: Match) => indices(m).filter((i) => m.seats[i].status !== "eliminated");
const responders = (m: Match) =>
  indices(m).filter((i) => i !== m.turn && m.seats[i].status === "active");
const nextCard = (s: Seat) =>
  s.hand.find((c) => String(c.value) === s.rule?.vector[s.nextIndex - 1]);
function event(m: Match, e: Omit<Event, "seq">) {
  m.events.push({ ...e, seq: m.events.length + 1 });
}
function phase(m: Match, p: Phase, now: number) {
  m.phase = p;
  m.token++;
  m.deadline = p === "FINISHED" ? null : now + m.config.durations[p];
  m.pending = null;
  m.predictions = {};
  m.finals = {};
}
function compare(a: Seat, b: Seat) {
  return (
    b.scoreTicks - a.scoreTicks ||
    b.hits - a.hits ||
    b.normalReveals - a.normalReveals ||
    a.skipUsed - b.skipUsed
  );
}
function finish(
  m: Match,
  candidates: number[],
  reason: NonNullable<Match["result"]>["reason"],
  now: number,
) {
  const sorted = candidates.slice().sort((a, b) => compare(m.seats[a], m.seats[b]));
  const ranking: number[][] = [];
  for (const id of sorted) {
    const group = ranking.at(-1);
    if (group && !compare(m.seats[id], m.seats[group[0]])) group.push(id);
    else ranking.push([id]);
  }
  m.result = { winners: ranking[0], ranking, reason };
  phase(m, "FINISHED", now);
}
function checkSurvivor(m: Match, now: number) {
  const ids = alive(m);
  if (ids.length !== 1) return false;
  finish(m, ids, "survivor", now);
  return true;
}
function advance(m: Match, start: number, now: number) {
  if (checkSurvivor(m, now)) return;
  for (let offset = 0; offset < m.seats.length; offset++) {
    const i = (start + offset) % m.seats.length,
      s = m.seats[i];
    if (s.status !== "active") continue;
    if (
      !s.hand.length ||
      s.nextIndex > 23 ||
      (!nextCard(s) && s.skipUsed === m.config.skipCosts.length)
    ) {
      s.status = "ended";
      event(m, { type: "END_SEQUENCE", seat: i });
      continue;
    }
    m.turn = i;
    phase(m, "TURN_DECIDE", now);
    return;
  }
  phase(m, "FINAL_DEDUCTION", now);
}
function setup(m: Match, now: number) {
  if (checkSurvivor(m, now)) return;
  if (m.phase === "EXCHANGE" && alive(m).every((i) => m.seats[i].exchangeDone))
    phase(m, "RULE_BUILD", now);
  if (m.phase === "RULE_BUILD" && alive(m).every((i) => m.seats[i].rule)) advance(m, m.first, now);
}
function score(m: Match, seat: number, ticks: number) {
  m.seats[seat].scoreTicks += ticks;
  event(m, { type: "SCORE", seat, ticks });
}
function skip(m: Match, i: number) {
  const s = m.seats[i];
  requireGame(s.skipUsed < m.config.skipCosts.length);
  score(m, i, -6 * m.config.skipCosts[s.skipUsed++]);
  event(m, { type: "SKIP", seat: i, index: s.nextIndex });
  s.entries.push({ kind: "skip", index: s.nextIndex++ });
  if (s.nextIndex === 24) s.status = "ended";
}
function reveal(m: Match, i: number, id: string, kind: "normal" | "penalty") {
  const s = m.seats[i],
    k = s.hand.findIndex((c) => c.id === id);
  requireGame(k >= 0 && String(s.hand[k].value) === s.rule?.vector[s.nextIndex - 1]);
  const [card] = s.hand.splice(k, 1);
  event(m, { type: kind, seat: i, value: card.value, index: s.nextIndex });
  s.entries.push({ kind, index: s.nextIndex++, card });
  if (kind === "normal") {
    requireGame(s.rule);
    s.normalReveals++;
    score(m, i, s.rule.rate * 6);
  } else s.penaltyReveals++;
  if (!s.hand.length || s.nextIndex === 24) s.status = "ended";
}
function resolvePlay(m: Match, now: number) {
  const owner = m.seats[m.turn],
    card = owner.hand.find((c) => c.id === m.pending);
  requireGame(card && owner.rule);
  const value = card.value;
  const others = responders(m);
  reveal(m, m.turn, card.id, "normal");
  const hits = others.filter((i) => m.predictions[i] === value);
  if (hits.length) {
    const pot = 6 * m.config.stealMultiplier * owner.rule.rate;
    score(m, m.turn, -pot);
    for (const i of hits) {
      m.seats[i].hits++;
      score(m, i, pot / hits.length);
    }
  }
  for (const i of others) {
    const predicted = m.predictions[i];
    if (predicted == null) continue;
    event(m, { type: "PREDICTION", seat: i, value: predicted, correct: predicted === value });
    if (predicted === value) continue;
    const s = m.seats[i];
    s.misses++;
    const card = nextCard(s);
    if (card) reveal(m, i, card.id, "penalty");
    else if (s.skipUsed < m.config.skipCosts.length) skip(m, i);
    else s.status = "ended";
  }
  advance(m, m.turn + 1, now);
}
function resolveFinal(m: Match, now: number) {
  const before = alive(m),
    removed = new Set<number>();
  for (const i of before) {
    const guess = m.finals[i];
    if (!guess) continue;
    event(m, { type: "FINAL_GUESS", seat: i, target: guess.target, correct: guess.correct });
    removed.add(guess.correct ? guess.target : i);
  }
  const survivors = before.filter((i) => !removed.has(i));
  if (survivors.length) for (const i of removed) m.seats[i].status = "eliminated";
  finish(
    m,
    survivors.length ? survivors : before,
    survivors.length === 1 ? "deduction" : "score",
    now,
  );
}
function lock(m: Match, i: number, source: string, now: number) {
  const s = m.seats[i];
  requireGame(!s.rule);
  s.rule = commit(
    source,
    s.hand.map((c) => c.value),
    m.config.policy,
    m.config.skipCosts.length,
  );
  s.lockedAt = now;
  event(m, { type: "LOCK_RULE", seat: i });
}
function timeout(m: Match, now: number) {
  switch (m.phase) {
    case "EXCHANGE":
      for (const i of alive(m)) m.seats[i].exchangeDone = true;
      setup(m, now);
      break;
    case "RULE_BUILD":
      for (const i of alive(m))
        if (!m.seats[i].rule)
          lock(m, i, `formula=${Math.min(...m.seats[i].hand.map((c) => c.value))}`, now);
      setup(m, now);
      break;
    case "TURN_DECIDE":
      m.seats[m.turn].status = "ended";
      event(m, { type: "END_SEQUENCE", seat: m.turn });
      advance(m, m.turn + 1, now);
      break;
    case "PREDICT_WINDOW":
      resolvePlay(m, now);
      break;
    case "FINAL_DEDUCTION":
      resolveFinal(m, now);
      break;
  }
}
function resign(m: Match, i: number, now: number) {
  m.seats[i].status = "eliminated";
  event(m, { type: "RESIGN", seat: i });
  if (checkSurvivor(m, now)) return;
  if (m.phase === "EXCHANGE" || m.phase === "RULE_BUILD") setup(m, now);
  else if (m.phase === "FINAL_DEDUCTION") {
    delete m.finals[i];
    for (const j of alive(m)) if (m.finals[j]?.target === i) m.finals[j] = null;
    if (alive(m).every((j) => j in m.finals)) resolveFinal(m, now);
  } else advance(m, m.turn, now);
}

export function reduce(state: Match, cmd: Command, now: number) {
  requireGame(cmd.token === state.token, "STALE_PHASE");
  requireGame(state.deadline !== null && Number.isSafeInteger(now));
  const m = structuredClone(state);
  if (cmd.actor === null) {
    requireGame(cmd.action.type === "TIMEOUT" && now >= state.deadline);
    timeout(m, now);
  } else {
    requireGame(now < state.deadline, "EXPIRED");
    const i = cmd.actor,
      s = m.seats[i],
      a = cmd.action;
    requireGame(Number.isInteger(i) && s && s.status !== "eliminated");
    switch (a.type) {
      case "RESIGN":
        resign(m, i, now);
        break;
      case "EXCHANGE":
      case "FINISH_EXCHANGE": {
        requireGame(m.phase === "EXCHANGE" && !s.exchangeDone);
        const ids = a.type === "EXCHANGE" ? a.ids : [];
        requireGame(Array.isArray(ids) && ids.length <= 5 && new Set(ids).size === ids.length);
        if (ids.length) {
          requireGame(s.exchangeUsed < 2);
          for (const id of ids) {
            const k = s.hand.findIndex((c) => c.id === id);
            requireGame(k >= 0);
            m.discard.push(...s.hand.splice(k, 1));
          }
          s.hand.push(...m.deck.splice(0, ids.length));
          s.exchangeUsed++;
          s.exchanged += ids.length;
          event(m, { type: "EXCHANGE", seat: i, value: ids.length });
        }
        if (!ids.length || s.exchangeUsed === 2) s.exchangeDone = true;
        setup(m, now);
        break;
      }
      case "LOCK_RULE":
        requireGame(m.phase === "RULE_BUILD");
        lock(m, i, a.source, now);
        setup(m, now);
        break;
      case "PLAY":
      case "SKIP":
      case "END_SEQUENCE":
        requireGame(m.phase === "TURN_DECIDE" && i === m.turn && s.status === "active");
        if (a.type === "PLAY") {
          requireGame(
            s.hand.some(
              (c) => c.id === a.id && String(c.value) === s.rule?.vector[s.nextIndex - 1],
            ),
          );
          phase(m, "PREDICT_WINDOW", now);
          m.pending = a.id;
          if (!responders(m).length) resolvePlay(m, now);
        } else {
          if (a.type === "SKIP") skip(m, i);
          else {
            s.status = "ended";
            event(m, { type: "END_SEQUENCE", seat: i });
          }
          advance(m, i + 1, now);
        }
        break;
      case "PASS_PREDICTION":
      case "PREDICT":
        requireGame(
          m.phase === "PREDICT_WINDOW" &&
            i !== m.turn &&
            s.status === "active" &&
            !(i in m.predictions),
        );
        if (a.type === "PREDICT")
          requireGame(Number.isInteger(a.value) && a.value >= 0 && a.value <= 99);
        m.predictions[i] = a.type === "PREDICT" ? a.value : null;
        if (responders(m).every((j) => j in m.predictions)) resolvePlay(m, now);
        break;
      case "GUESS_RULE":
      case "SUBMIT_FINAL_GUESS": {
        const final = a.type === "SUBMIT_FINAL_GUESS";
        requireGame(
          final
            ? m.phase === "FINAL_DEDUCTION" && !(i in m.finals)
            : ["TURN_DECIDE", "PREDICT_WINDOW"].includes(m.phase),
        );
        requireGame(Number.isInteger(a.target) && a.target !== i && alive(m).includes(a.target));
        const rule = m.seats[a.target].rule;
        requireGame(rule);
        const correct = equivalent(hypothesis(a.source), rule.vector);
        if (final) {
          m.finals[i] = { target: a.target, source: a.source, correct };
          if (alive(m).every((j) => j in m.finals)) resolveFinal(m, now);
        } else {
          m.seats[correct ? a.target : i].status = "eliminated";
          event(m, { type: "GUESS_RULE", seat: i, target: a.target, correct });
          advance(m, m.turn, now);
        }
        break;
      }
      case "PASS_FINAL_GUESS":
        requireGame(m.phase === "FINAL_DEDUCTION" && !(i in m.finals));
        m.finals[i] = null;
        if (alive(m).every((j) => j in m.finals)) resolveFinal(m, now);
        break;
      default:
        requireGame(false);
    }
  }
  m.revision++;
  validateInvariant(m);
  return { state: m, events: m.events.slice(state.events.length) };
}
