import { commit, hypothesis, equivalent } from "@aporia/sequence";
import {
  createMatch,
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
  m.deadline =
    p === "FINISHED"
      ? null
      : now + (p === "KEEP" ? m.config.series!.keepMs : m.config.durations[p]);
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
function rank(ids: number[], cmp: (a: number, b: number) => number) {
  const groups: number[][] = [];
  for (const i of ids.sort(cmp)) {
    const last = groups.at(-1);
    if (last && cmp(last[0], i) === 0) last.push(i);
    else groups.push([i]);
  }
  return groups;
}
function settle(m: Match, now: number) {
  const p = m.series!,
    c = m.config.series!,
    seats = m.seats;
  const correct = seats.map((_, i) => !!m.finals[i]?.correct);
  const eligible = alive(m).filter((i) => !p.forfeit.includes(i));
  const ranking = rank(
    eligible,
    (a, b) =>
      seats[b].scoreTicks - seats[a].scoreTicks ||
      Number(correct[b]) - Number(correct[a]) ||
      compare(seats[a], seats[b]),
  );
  const points = seats.map((_, i) => (m.finals[i] ? (correct[i] ? c.success : c.failure) * 12 : 0));
  let pos = 0;
  for (const group of ranking) {
    const share =
      (c.ranks.slice(pos, pos + group.length).reduce((a, b) => a + b, 0) * 12) / group.length;
    for (const i of group) points[i] += share;
    pos += group.length;
  }
  const out = indices(m).filter((i) => !eligible.includes(i));
  if (out.length) ranking.push(out);
  p.totals = p.totals.map((n, i) => n + points[i]);
  p.history.push({
    first: m.first,
    round: p.round,
    ranking,
    points,
    scores: seats.map((s) => s.scoreTicks),
    hits: seats.map((s) => s.hits),
    correct,
    costs: seats.map((s) => s.rule?.cost ?? 0),
    types: seats.map((s) =>
      !s.rule
        ? "none"
        : s.rule.source.includes("if")
          ? "branch"
          : s.rule.source.includes("initial")
            ? "recurrence"
            : s.rule.source.includes("n", 8)
              ? "formula"
              : "constant",
    ),
    kept: seats.map((_, i) => p.keeps[i]?.length ?? 0),
  });
  event(m, { type: "SET_END", value: p.number });
  if (p.number === c.sets) {
    const stats = seats.map((_, i) => [
      p.totals[i],
      p.history.filter((h) => h.correct[i]).length,
      ...(["scores", "hits"] as const).map((k) => p.history.reduce((n, h) => n + h[k][i], 0)),
    ]);
    const order = rank(alive(m), (a, b) => stats[b].reduce((v, n, k) => v || n - stats[a][k], 0));
    m.result = { ranking: order, winners: order[0], reason: "score" };
    phase(m, "FINISHED", now);
    return;
  }
  p.keeps = {};
  p.choice =
    c.start === "loser"
      ? ranking
          .flat()
          .filter((i) => alive(m).includes(i))
          .at(-1)
      : undefined;
  delete p.starter;
  phase(m, "KEEP", now);
  if (!c.keep && p.choice === undefined) refill(m, now);
}
function refill(m: Match, now: number) {
  const p = m.series!,
    c = m.config.series!,
    n = m.seats.length;
  const kept = m.seats.map((s, i) => s.hand.filter((card) => p.keeps[i]?.includes(card.id)));
  const ids = new Set(kept.flat().map((card) => card.id));
  const cards = [
    ...m.deck,
    ...m.discard,
    ...m.seats.flatMap((s) => [...s.hand, ...s.entries.flatMap((e) => (e.card ? [e.card] : []))]),
  ];
  const order = p.orders.shift();
  const pool = (order ? order.map((i) => cards[i]) : cards).filter((card) => !ids.has(card.id));
  const hands = kept.flatMap((hand) => [...hand, ...pool.splice(0, 20 - hand.length)]);
  const start = p.starter ?? (c.start === "fixed" ? m.first : (m.first + 1) % n);
  const first = indices(m)
    .map((i) => (start + i) % n)
    .find((i) => m.seats[i].status !== "eliminated")!;
  const next = createMatch([...hands, ...pool], n, first, now, m.config);
  m.seats.forEach((s, i) => {
    if (s.status === "eliminated") next.seats[i].status = "eliminated";
  });
  p.number++;
  p.round = 1;
  p.queue = [];
  p.played = 0;
  p.forfeit = [];
  delete p.choice;
  Object.assign(m, next, { series: p, events: m.events, token: m.token + 1, revision: m.revision });
  event(m, { type: "SET_START", value: p.number });
}
function seriesTurn(m: Match, now: number) {
  const p = m.series!,
    c = m.config.series!;
  p.played = 0;
  for (;;) {
    if (!p.queue.length) {
      if (!m.seats.some((s) => s.status === "active") || p.round >= c.rounds) break;
      p.round++;
      const start = m.first + (c.start === "round" ? p.round - 1 : 0);
      p.queue = indices(m).map((i) => (i + start) % m.seats.length);
    }
    const i = p.queue.shift()!,
      s = m.seats[i];
    if (s.status !== "active") continue;
    if (
      s.nextIndex > m.config.policy.limit! ||
      (!nextCard(s) && s.skipUsed === m.config.skipCosts.length)
    ) {
      s.status = "ended";
      continue;
    }
    m.turn = i;
    phase(m, "TURN_DECIDE", now);
    return;
  }
  phase(m, "FINAL_DEDUCTION", now);
  for (const i of p.forfeit) m.finals[i] = null;
  if (alive(m).every((i) => i in m.finals)) resolveFinal(m, now);
}
function advance(m: Match, start: number, now: number) {
  if (checkSurvivor(m, now)) return;
  if (m.series) return seriesTurn(m, now);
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
  if (m.phase === "RULE_BUILD" && alive(m).every((i) => m.seats[i].rule)) {
    if (m.series) m.series.round = 0;
    advance(m, m.first, now);
  }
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
  if (s.nextIndex > (m.config.policy.limit ?? 23)) s.status = "ended";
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
  if (!s.hand.length || s.nextIndex > (m.config.policy.limit ?? 23)) s.status = "ended";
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
  if (hits.includes(m.first) && m.config.series?.bonus) {
    const extra = 6 * m.config.series.bonus * owner.rule.rate;
    score(m, m.turn, -extra);
    score(m, m.first, extra);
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
  if (
    m.series &&
    ++m.series.played < m.config.series!.maxPlay &&
    owner.status === "active" &&
    nextCard(owner)
  ) {
    phase(m, "TURN_DECIDE", now);
    return;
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
  if (m.series) return settle(m, now);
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
    case "KEEP":
      refill(m, now);
      break;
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
      if (m.series?.played) {
        advance(m, m.turn + 1, now);
        break;
      }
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
  if (m.phase === "KEEP") {
    if (alive(m).every((j) => j in m.series!.keeps)) refill(m, now);
    return;
  }
  if (m.series && m.phase === "PREDICT_WINDOW" && i !== m.turn) {
    delete m.predictions[i];
    if (responders(m).every((j) => j in m.predictions)) resolvePlay(m, now);
    return;
  }
  if (m.series && m.phase === "TURN_DECIDE" && i !== m.turn) return;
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
      case "KEEP": {
        const p = m.series;
        requireGame(
          p &&
            m.phase === "KEEP" &&
            !(i in p.keeps) &&
            a.ids.length <= m.config.series!.keep &&
            new Set(a.ids).size === a.ids.length &&
            a.ids.every((id) => s.hand.some((card) => card.id === id)),
        );
        if (a.starter !== undefined) {
          requireGame(i === p.choice && alive(m).includes(a.starter));
          p.starter = a.starter;
        }
        p.keeps[i] = [...a.ids];
        if (alive(m).every((j) => j in p.keeps)) refill(m, now);
        break;
      }
      case "FORFEIT_SET":
        requireGame(m.series && m.phase === "TURN_DECIDE" && i === m.turn);
        m.series.forfeit.push(i);
        s.status = "ended";
        event(m, { type: a.type, seat: i });
        advance(m, i + 1, now);
        break;
      case "END_TURN":
        requireGame(m.series?.played && m.phase === "TURN_DECIDE" && i === m.turn);
        advance(m, i + 1, now);
        break;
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
          if (a.type === "SKIP") {
            requireGame(!m.series?.played);
            skip(m, i);
          } else {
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
            : !m.series && ["TURN_DECIDE", "PREDICT_WINDOW"].includes(m.phase),
        );
        requireGame(Number.isInteger(a.target) && a.target !== i && alive(m).includes(a.target));
        const rule = m.seats[a.target].rule;
        requireGame(rule);
        const correct = equivalent(
          hypothesis(a.source, m.config.policy.terms),
          rule.vector,
          m.config.policy.terms,
        );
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
