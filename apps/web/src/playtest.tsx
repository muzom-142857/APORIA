import { useEffect, useRef, useState } from "react";
import type { Table } from "./client.ts";
const categories = {
  EXCHANGE: "카드 교환",
  RULE_BUILD: "규칙 설계",
  TURN_DECIDE: "일반 턴 결정",
  PREDICT_WINDOW: "숫자 예측",
  FINAL_DEDUCTION: "최종 추론",
  KEEP: "세트 간 준비",
};
const questions = [
  "수열 설계 난이도",
  "전략적 선택의 다양성",
  "심리전의 재미",
  "경기 길이",
  "규칙의 이해 가능성",
  "재경기 의향",
];
type Sample = { phase: keyof typeof categories; set: number; ms: number };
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
              Object.hasOwn(categories, s.phase) &&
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
  const [ratings, rate] = useState<number[]>(questions.map(() => 0));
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
      ratings: Object.fromEntries(questions.map((q, i) => [q, ratings[i]])),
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
      <summary>플레이테스트{enabled && !p.result ? " · 기록 중" : ""}</summary>
      <p>선택 사항 · 내 결정 시간만 이 탭에 기록합니다. 서버로 전송하지 않습니다.</p>
      {!p.result && (
        <button
          onClick={() => {
            save(key + "-active", enabled ? "0" : "1");
            setEnabled(!enabled);
          }}
        >
          {enabled ? "기록 일시정지" : "시간 기록 시작"}
        </button>
      )}
      {p.result && (
        <>
          {Object.entries(categories).map(([k, label]) => (
            <span key={k}>
              {label} ·{" "}
              {(
                samples.current.filter((x) => x.phase === k).reduce((a, b) => a + b.ms, 0) / 1000
              ).toFixed(1)}
              초{" "}
            </span>
          ))}
          <p>1 낮음 ~ 5 높음 · 경기 길이는 1 너무 짧음, 3 적당함, 5 너무 김</p>
          {questions.map((q, i) => (
            <label key={q}>
              {q}
              <select
                value={ratings[i]}
                onChange={(e) =>
                  rate(ratings.map((x, j) => (j === i ? Number(e.target.value) : x)))
                }
              >
                <option value={0}>미응답</option>
                {[1, 2, 3, 4, 5].map((x) => (
                  <option key={x}>{x}</option>
                ))}
              </select>
            </label>
          ))}
          <button onClick={download}>평가와 시간 기록 저장</button>
        </>
      )}
    </details>
  );
}
