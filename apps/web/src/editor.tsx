import { msg, seatName, errorText, useLocale } from "./i18n.ts";
import { useMemo, useState } from "react";
import { parseRule, preview, RuleError, hypothesis } from "@aporia/sequence";
import { Check, LockKeyhole } from "lucide-react";
import type { Client, Table } from "./client.ts";
import { Dialog } from "./common.tsx";
function problem(e: unknown) {
  return e instanceof RuleError
    ? msg("position", errorText(e.code), e.position + 1)
    : errorText("INVALID_RULE");
}
export function Vector({ items }: { items: string[] }) {
  return (
    <ol className="vector" aria-label={msg("sequence", items.length)}>
      {items.map((v, i) => (
        <li key={i}>
          <small>{msg("term", i + 1)}</small>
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
  const locale = useLocale();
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
        if (index >= (rules.limit ?? 23)) return msg("hidden");
        if (stopped || !pool.length) return msg("afterEnd");
        const i = pool.indexOf(v);
        if (i >= 0) {
          pool.splice(i, 1);
          points += p.rate;
          return msg("held");
        }
        const reason = BigInt(v) < 0n || BigInt(v) > 99n ? msg("range") : msg("missing");
        if (skips < rules.skipCosts.length) points -= rules.skipCosts[skips++];
        else stopped = true;
        return reason;
      });
      return { ...p, points, labels, error: "" };
    } catch (e) {
      return { error: problem(e), vector: undefined, playablePrefix: 0, cost: 0, rate: 0 };
    }
  }, [source, t, locale]);
  if (t.self.rule)
    return (
      <section className="panel">
        <h2>
          <Check />
          {msg("locked")}
        </h2>
        <code>{t.self.rule.source}</code>
        <p>{msg("waitLock")}</p>
      </section>
    );
  return (
    <section className="panel">
      <details className="editor-hand">
        <summary>{msg("handSize", t.self.hand.length)}</summary>
        <p>
          {t.self.hand
            .map((c) => c.value)
            .sort((a, b) => a - b)
            .join(" · ")}
        </p>
      </details>
      <div className="segmented">
        {[
          ["formula", msg("formula")],
          ["next", msg("recurrence")],
        ].map(([k, v]) => (
          <button key={k} aria-pressed={k === mode} onClick={() => setMode(k)}>
            {v}
          </button>
        ))}
      </div>
      {mode === "formula" ? (
        <label>
          {msg("formulaField")}{" "}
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
            {msg("initial")} <input value={initial} onChange={(e) => setInitial(e.target.value)} />
          </label>
          <label>
            {msg("nextField")}{" "}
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
        <summary>{msg("syntax")}</summary>
        <p>{msg("example")}</p>
        <p>{msg("notation")}</p>
        <p>{msg("costs")}</p>
      </details>
      {result.vector ? (
        <>
          <h3>{msg("preview", result.vector.length)}</h3>
          <div className="metric-row">
            <span>
              {msg("complexity")} <b>{result.cost}</b>
            </span>
            <span>
              {msg("perCard")}{" "}
              <b>
                {result.rate}
                {msg("pts")}
              </b>
            </span>
            <span>
              {msg("streak")} <b>{msg("terms", result.playablePrefix)}</b>
            </span>
            <span>
              {msg("estimate")}{" "}
              <b>
                {result.points}
                {msg("pts")}
              </b>
            </span>
          </div>
          <ol className="vector">
            {result.vector.map((v, i) => (
              <li key={i}>
                <small>{msg("term", i + 1)}</small>
                <b>{v}</b>
                <small>{result.labels[i]}</small>
              </li>
            ))}
          </ol>
          <p>
            {msg("planned")} {result.skipPlan.join(", ") || msg("none")}
          </p>
          {!result.playablePrefix && <p role="status">{msg("noFirst")}</p>}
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
          {msg("lock")}
        </button>
      </div>
      {confirm && (
        <Dialog title={msg("lockTitle")} close={() => setConfirm(false)}>
          <pre>{source}</pre>
          <p>{msg("confirmCost", result.cost, result.rate)}</p>
          <button
            className="primary wide"
            onClick={() => {
              setConfirm(false);
              void client.send("LOCK_RULE", { source });
            }}
          >
            {msg("confirmLock")}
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
  const locale = useLocale();
  const valid = useMemo(() => {
    try {
      return { vector: hypothesis(source, t.pub.rules.terms) };
    } catch (e) {
      return { error: problem(e) };
    }
  }, [source, t.pub.rules.terms, locale]);
  return (
    <Dialog title={msg("deduce")} close={close}>
      <label>
        {msg("target")}{" "}
        <select value={target} onChange={(e) => setTarget(+e.target.value)}>
          {candidates.map((s) => (
            <option key={s.id} value={s.id}>
              {seatName(client.room!.seats[s.id], s.id)}
            </option>
          ))}
        </select>
      </label>
      <p>{msg("deduceHelp")}</p>
      <label>
        {msg("guessField")}{" "}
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
        {t.pub.series ? msg("risk", Math.abs(t.pub.series.failure)) : msg("riskClassic")}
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
        {msg("submitGuess")}
      </button>
    </Dialog>
  );
}
