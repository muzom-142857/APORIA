import { msg } from "./i18n.ts";
import { useEffect, useRef, useState } from "react";
import type { Table } from "./client.ts";
const categories = () => ({
  EXCHANGE: msg("exchange"),
  RULE_BUILD: msg("design"),
  TURN_DECIDE: msg("turnTime"),
  PREDICT_WINDOW: msg("predictPhase"),
  FINAL_DEDUCTION: msg("final"),
  KEEP: msg("between"),
});
const questions = () => [
  msg("designRating"),
  msg("variety"),
  msg("mindGames"),
  msg("duration"),
  msg("clarity"),
  msg("again"),
];
type Sample = { phase: keyof ReturnType<typeof categories>; set: number; ms: number };
// Recording must not block play when storage is unavailable.
function load(key: string) {
  try {
    return sessionStorage.getItem(key);
  } catch {
    return null;
  }
}
function save(key: string, value: string) {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    /* In-memory samples remain available. */
  }
}
function readSamples(key: string): Sample[] {
  try {
    const rows = JSON.parse(load(key) ?? "[]");
    return Array.isArray(rows)
      ? rows
          .filter(
            (s) =>
              s &&
              Object.hasOwn(categories(), s.phase) &&
              Number.isFinite(s.ms) &&
              Number.isInteger(s.set),
          )
          .map(({ phase, set, ms }) => ({ phase, set, ms }))
      : [];
  } catch {
    return [];
  }
}
export function Playtest({ t }: { t: Table }) {
  const { pub: p, self: s } = t;
  const key = "aporia-lab-" + p.matchId + "-" + s.id;
  const [enabled, setEnabled] = useState(() => load(key + "-active") === "1");
  const [initial] = useState(() => readSamples(key));
  const samples = useRef(initial);
  const [ratings, rate] = useState<number[]>(questions().map(() => 0));
  const pending = s.legalActions.some((a) => a !== "RESIGN" && a !== "GUESS_RULE");
  const set = p.series?.number ?? 1;
  useEffect(() => {
    const phase = p.phase;
    if (!enabled || !pending || phase === "FINISHED") return;
    let start = performance.now(),
      elapsed = 0;
    const change = () => {
      if (document.hidden) elapsed += performance.now() - start;
      else start = performance.now();
    };
    document.addEventListener("visibilitychange", change);
    return () => {
      document.removeEventListener("visibilitychange", change);
      if (!document.hidden) elapsed += performance.now() - start;
      const ms = Math.round(elapsed);
      if (ms > 0) {
        samples.current.push({ phase, set, ms });
        save(key, JSON.stringify(samples.current));
      }
    };
  }, [enabled, key, p.phase, p.phaseToken, pending, set]);
  const [, refresh] = useState(0);
  useEffect(() => {
    if (p.result) refresh((x) => x + 1);
  }, [!!p.result]);
  function download() {
    const data = {
      rules: p.rulesetVersion,
      samples: samples.current,
      ratings: Object.fromEntries(questions().map((q, i) => [q, ratings[i]])),
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "aporia-playtest.json";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <details className="playtest">
      <summary>
        {msg("playtest")}
        {enabled && !p.result ? msg("recording") : ""}
      </summary>
      <p>{msg("privacy")}</p>
      {!p.result && (
        <button
          onClick={() => {
            save(key + "-active", enabled ? "0" : "1");
            setEnabled(!enabled);
          }}
        >
          {enabled ? msg("pause") : msg("record")}
        </button>
      )}
      {p.result && (
        <>
          {Object.entries(categories()).map(([k, label]) => (
            <span key={k}>
              {label} ·{" "}
              {(
                samples.current.filter((x) => x.phase === k).reduce((a, b) => a + b.ms, 0) / 1000
              ).toFixed(1)}
              {msg("sec")}
            </span>
          ))}
          <p>{msg("scale")}</p>
          {questions().map((q, i) => (
            <label key={q}>
              {q}
              <select
                value={ratings[i]}
                onChange={(e) =>
                  rate(ratings.map((x, j) => (j === i ? Number(e.target.value) : x)))
                }
              >
                <option value={0}>{msg("noAnswer")}</option>
                {[1, 2, 3, 4, 5].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
          ))}
          <button onClick={download}>{msg("download")}</button>
        </>
      )}
    </details>
  );
}
