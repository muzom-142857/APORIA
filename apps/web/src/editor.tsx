import { useMemo, useState } from "react";
import { parseRule, preview, RuleError, hypothesis } from "@aporia/sequence";
import { Check, LockKeyhole } from "lucide-react";
import type { Client, Table } from "./client.ts";
import { Dialog } from "./common.tsx";
function problem(e: unknown) {
  if (!(e instanceof RuleError)) return "유효한 규칙을 입력하세요.";
  const messages: Record<string, string> = {
    DIV_ZERO: "0으로 나눌 수 없습니다.",
    COST_LIMIT: "등록 복잡도 한도를 넘었습니다.",
    NON_INTEGER_TERM: "각 항은 정수여야 합니다.",
    INDEX_TEST: "조건에서 항 번호를 상수와 직접 비교할 수 없습니다.",
    REFERENCE: "일반항과 초기값 개수에 맞는 이전 항을 사용하세요.",
    SYNTAX: "괄호와 연산자, 함수 이름을 확인하세요.",
    EXPONENT_LIMIT: "지수는 0~8의 정수입니다.",
  };
  return `${messages[e.code] ?? "수식을 확인하세요."} · ${e.position + 1}번째 문자`;
}
export function Vector({ items }: { items: string[] }) {
  return (
    <ol className="vector" aria-label={items.length + "항 수열"}>
      {items.map((v, i) => (
        <li key={i}>
          <small>{i + 1}항</small>
          <b>{v}</b>
        </li>
      ))}
    </ol>
  );
}
export function Editor({ client, t }: { client: Client; t: Table }) {
  const [mode, setMode] = useState("formula"),
    [expr, setExpr] = useState("n"),
    [initial, setInitial] = useState(String(Math.min(...t.self.hand.map((c) => c.value)))),
    [next, setNext] = useState("prev+1"),
    [confirm, setConfirm] = useState(false);
  const source = mode === "formula" ? "formula=" + expr : `initial=${initial}\nnext=${next}`;
  const result = useMemo(() => {
    try {
      const hand = t.self.hand.map((c) => c.value),
        rules = t.pub.rules;
      const p = preview(parseRule(source), hand, rules, rules.skipCosts.length);
      const pool = hand.map(String);
      let skips = 0,
        points = 0,
        stopped = false;
      const labels = p.vector.map((v, index) => {
        if (index >= (rules.limit ?? 23)) return "검증용";
        if (stopped || !pool.length) return "종료 이후";
        const i = pool.indexOf(v);
        if (i >= 0) {
          pool.splice(i, 1);
          points += p.rate;
          return "보유";
        }
        const reason = BigInt(v) < 0n || BigInt(v) > 99n ? "범위 밖" : "패 부족";
        if (skips < rules.skipCosts.length) points -= rules.skipCosts[skips++];
        else stopped = true;
        return reason;
      });
      return { ...p, points, labels, error: "" };
    } catch (e) {
      return { error: problem(e), vector: undefined, playablePrefix: 0, cost: 0, rate: 0 };
    }
  }, [source, t]);
  if (t.self.rule)
    return (
      <section className="panel">
        <h2>
          <Check />
          규칙 잠금 완료
        </h2>
        <code>{t.self.rule.source}</code>
        <p>다른 참가자의 잠금을 기다립니다.</p>
      </section>
    );
  return (
    <section className="panel">
      <details className="editor-hand">
        <summary>내 손패 {t.self.hand.length}장</summary>
        <p>
          {t.self.hand
            .map((c) => c.value)
            .sort((a, b) => a - b)
            .join(" · ")}
        </p>
      </details>
      <div className="segmented">
        {[
          ["formula", "일반항"],
          ["next", "점화식"],
        ].map(([k, v]) => (
          <button key={k} aria-pressed={k === mode} onClick={() => setMode(k)}>
            {v}
          </button>
        ))}
      </div>
      {mode === "formula" ? (
        <label>
          일반항 수식
          <input
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={expr}
            maxLength={4096}
            onChange={(e) => setExpr(e.target.value)}
          />
        </label>
      ) : (
        <>
          <label>
            초기값
            <input value={initial} onChange={(e) => setInitial(e.target.value)} />
          </label>
          <label>
            다음 항 수식
            <input
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={next}
              onChange={(e) => setNext(e.target.value)}
            />
          </label>
        </>
      )}
      <details>
        <summary>문법과 복잡도 비용</summary>
        <p>
          n은 항 번호, prev와 prev2는 이전 항입니다. 초기값 두 개는 [1,2]처럼 입력하세요. 조건은 if
          조건 then 식 else 식입니다.
        </p>
        <p>
          사칙연산·단항 부호·abs·이전 항·비교·논리 연산은 1점, %, ^, sqrt, floor, ceil, digitSum,
          digitCount, reverseDigits, 조건 분기는 2점입니다. prime, divisorCount, isPrime, isEven,
          isOdd는 3점입니다. 서로 다른 정수 상수는 각각 1점입니다.
        </p>
      </details>
      {result.vector ? (
        <>
          <h3>{result.vector.length}항 미리보기</h3>
          <div className="metric-row">
            <span>
              복잡도 <b>{result.cost}</b>
            </span>
            <span>
              카드당 <b>{result.rate}점</b>
            </span>
            <span>
              연속 공개 <b>{result.playablePrefix}항</b>
            </span>
            <span>
              예측 제외 예상 <b>{result.points}점</b>
            </span>
          </div>
          <ol className="vector">
            {result.vector.map((v, i) => (
              <li key={i}>
                <small>{i + 1}항</small>
                <b>{v}</b>
                <small>{result.labels[i]}</small>
              </li>
            ))}
          </ol>
          <p>예상 생략 항 · {result.skipPlan.join(", ") || "없음"}</p>
          {!result.playablePrefix && (
            <p role="status">첫 항에 해당하는 카드를 손에 가지고 있어야 합니다.</p>
          )}
        </>
      ) : (
        <p role="status">{result.error}</p>
      )}
      <div className="editor-submit">
        <button
          className="primary"
          disabled={!result.playablePrefix}
          onClick={() => setConfirm(true)}
        >
          <LockKeyhole size={16} />
          규칙 잠금
        </button>
      </div>
      {confirm && (
        <Dialog title="이 규칙을 잠글까요?" close={() => setConfirm(false)}>
          <pre>{source}</pre>
          <p>
            복잡도 {result.cost} · 정상 공개당 {result.rate}점입니다. 잠근 뒤에는 수정할 수
            없습니다.
          </p>
          <button
            className="primary wide"
            onClick={() => {
              setConfirm(false);
              void client.send("LOCK_RULE", { source });
            }}
          >
            잠금 확정
          </button>
        </Dialog>
      )}
    </section>
  );
}
export function Guess({ client, t, close }: { client: Client; t: Table; close: () => void }) {
  const candidates = t.pub.seats.filter((s) => s.id !== t.self.id && s.status !== "eliminated");
  const [target, setTarget] = useState(candidates[0].id),
    [source, setSource] = useState("formula=n"),
    [sure, setSure] = useState(false);
  const valid = useMemo(() => {
    try {
      return { vector: hypothesis(source, t.pub.rules.terms) };
    } catch (e) {
      return { error: problem(e) };
    }
  }, [source, t.pub.rules.terms]);
  return (
    <Dialog title="규칙 추론" close={close}>
      <label>
        추론 대상
        <select value={target} onChange={(e) => setTarget(+e.target.value)}>
          {candidates.map((s) => (
            <option key={s.id} value={s.id}>
              {client.room?.seats[s.id]?.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        가설 수식
        <textarea
          rows={3}
          value={source}
          onChange={(e) => {
            setSource(e.target.value);
            setSure(false);
          }}
        />
      </label>
      {valid.vector ? <Vector items={valid.vector} /> : <p>{valid.error}</p>}
      <label className="check">
        <input type="checkbox" checked={sure} onChange={(e) => setSure(e.target.checked)} />
        {t.pub.series
          ? "오답 시 누적 점수에서 " + Math.abs(t.pub.series.failure) + "점을 잃습니다."
          : "오답이면 탈락할 수 있음을 확인했습니다."}
      </label>
      <button
        className="primary wide"
        disabled={!sure || !valid.vector}
        onClick={() => {
          close();
          void client.send(
            t.pub.phase === "FINAL_DEDUCTION" ? "SUBMIT_FINAL_GUESS" : "GUESS_RULE",
            { targetId: target, source },
          );
        }}
      >
        추론 제출
      </button>
    </Dialog>
  );
}
