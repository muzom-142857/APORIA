import { simulate } from "../packages/simulator/src/index.ts";
import { v02 } from "../packages/game-engine/src/model.ts";
import { experimental, styles } from "../packages/bot/src/lab.ts";
import { library } from "../packages/bot/src/library.ts";
import { writeFileSync } from "node:fs";
const [variant, part = "0", size = "108", offset = "0"] = process.argv.slice(2);
const rows = [];
const controlled = variant === "balanced",
  levelTest = variant === "level",
  matrix = variant === "matrix" || controlled || levelTest,
  validation = variant.includes("final");
const matched = variant.includes("matched");
const levels = ["Easy", "Normal", "Hard"];
const params = variant.split("-");
for (let i = +offset; i < +offset + Number(size); i++) {
  const pair = i >> 1,
    n = matched
      ? Number(variant.at(-1))
      : matrix
        ? 2
        : validation
          ? Number(variant.at(-1))
          : 2 + (pair % 3);
  const seed =
    (matched ? 5600000 : validation ? 3100000 : matrix ? 2400000 : 1300000) + pair + 100000 * n;
  const first = matched
    ? Math.floor(pair / 3) % n
    : validation
      ? (pair + (i % 2)) % n
      : Math.floor(pair / 3) % n;
  const config = v02(n);
  if (params.includes("long")) Object.assign(config.policy, { terms: 12, limit: 10 });
  if (params.includes("one")) config.series.maxPlay = 1;
  if (params.includes("eight")) config.series.rounds = 8;
  if (params.includes("cap12")) config.policy.maxCost = 12;
  if (params.includes("fee1")) config.policy.branchCost = 1;
  if (params.includes("fee2")) config.policy.branchCost = 2;
  if (params.includes("B"))
    config.policy.rewardBands = [
      [4, 4],
      [10, 3],
    ];
  if (params.includes("C"))
    config.policy.rewardBands = [
      [7, 4],
      [12, 3],
    ];
  if (params.includes("D")) config.policy.rewardBands = [[12, 4]];
  const gate = params.find((x) => x.startsWith("gate"))?.at(-1) ?? "A";
  const order = Array.from({ length: n }, (_, k) => (k + (validation ? 0 : i % 2)) % n);
  const pairs = styles.flatMap((a, j) => styles.slice(j + 1).map((b) => [a, b]));
  const roles = order.map((k) =>
    levelTest ? "Greedy" : matrix ? pairs[pair % 21][k] : styles[(pair * 5 + k * 3) % 7],
  );
  const difficulties = order.map((k) =>
    matched
      ? levels[pair % 3]
      : controlled
        ? levels[Math.floor(pair / 21) % 3]
        : levelTest
          ? levels[(pair + k) % 3]
          : levels[(Math.floor(pair / 11) + k * 2) % 3],
  );
  const db = library(config.policy.terms);
  library(config.policy.terms, true);
  if (config.policy.branchCost && db.flat().filter((c) => c.kind === "branch").length < 500)
    throw Error("branch coverage");
  const designs = [],
    ends = [],
    forecasts = [],
    finals = [],
    work = Array.from({ length: n }, () => [0, 0, 0, 0]);
  let last,
    ms = 0,
    penalty = 0;
  const policy = (v, d) => {
    const id = v.self.id;
    const start = performance.now();
    last = experimental(v, d, roles[id], gate, params.includes("reset"));
    const duration = performance.now() - start;
    work[id][0] += last.slots;
    work[id][1] += last.visited;
    work[id][2] += duration;
    if (!["PASS_PREDICTION", "PASS_FINAL_GUESS", "END_TURN"].includes(last.action.type))
      work[id][3]++;
    if (last.search) {
      const { best: b, unique, branches } = last.search;
      designs.push([
        id,
        b.c.kind,
        b.c.key,
        b.cost,
        b.played,
        b.required,
        b.gain,
        b.c.exposure,
        b.c.distinct,
        b.retention,
        unique,
        branches,
      ]);
    }
    return last.action;
  };
  const observe = (before, after, id, a) => {
    for (let j = before.events.length; j < after.events.length; j++)
      if (after.events[j].type === "penalty") penalty++;
    const m = last.model;
    if (m) {
      const target = before.seats[m.id];
      if (before.phase === "PREDICT_WINDOW")
        forecasts.push([
          id,
          m.prob,
          a.type === "PREDICT",
          a.value === Number(target.rule.vector[target.nextIndex - 1]),
        ]);
      else
        finals.push([
          id,
          m.observed,
          m.confidence,
          a.type === "SUBMIT_FINAL_GUESS",
          m.candidates.has(target.rule.vector.join(",")),
          m.best?.key === target.rule.vector.join(","),
          designs.findLast((d) => d[0] === m.id)[1],
        ]);
    }
    before.seats.forEach((s, k) => {
      if (s.status !== "active") return;
      const t = after.seats[k];
      if (
        t.status === "active" &&
        !(after.phase === "FINAL_DEDUCTION" && before.phase !== "FINAL_DEDUCTION")
      )
        return;
      if (before.phase === "FINAL_DEDUCTION") return;
      const missing = !t.hand.some((c) => String(c.value) === t.rule?.vector[t.nextIndex - 1]);
      ends.push(
        k !== before.turn && before.phase === "PREDICT_WINDOW" && t.misses > s.misses
          ? "penalty"
          : t.nextIndex > config.policy.limit
            ? "limit"
            : t.status === "active"
              ? "round"
              : missing && t.skipUsed === 2
                ? "skips"
                : missing
                  ? "missing"
                  : a.type === "END_SEQUENCE"
                    ? "voluntary"
                    : "other",
      );
    });
  };
  const base = { i, seed, n, first, roles, difficulties, work, designs, forecasts, finals, ends };
  try {
    const r = simulate({
      seed,
      seats: n,
      first,
      difficulties,
      config,
      policy,
      observe,
      timing: (t) => (ms = t),
    });
    rows.push({
      ...base,
      ms,
      w: r.winners,
      h: r.history.map((h) => [h.first, h.ranking[0], h.points, h.kept, h.round]),
      metrics: r.metrics,
      penalty,
    });
  } catch (e) {
    if (e.message !== "NO_DESIGN") throw e;
    rows.push({ ...base, failed: true });
  }
}
writeFileSync(
  (process.env.OUT ?? "/tmp/lab") + "/" + variant + "_" + part + ".json",
  JSON.stringify(rows),
);
