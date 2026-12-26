import { useState } from "react";
import { Compass, Eclipse, Feather, Mountain, Crown, Layers3 } from "lucide-react";
import { matchPoints, Dialog, ticks } from "./common.tsx";
import { Vector } from "./editor.tsx";
import type { Table } from "./client.ts";

export function place(count: number, index: number, self: number) {
  const slots =
    count === 2
      ? ["south", "north"]
      : count === 3
        ? ["south", "west", "east"]
        : ["south", "west", "north", "east"];
  return slots[(index - self + count) % count];
}
const seals = [Compass, Mountain, Feather, Eclipse];
export function Medal({ id }: { id: number }) {
  const Icon = seals[id % 4];
  return (
    <span className={"seat-medal seal-" + id}>
      <Icon strokeWidth={1.3} />
    </span>
  );
}
export function Felt() {
  return (
    <div className="rail" aria-hidden="true">
      <div className="felt">
        <div className="table-stamp">
          <Compass strokeWidth={0.85} />
          <span>APORIA</span>
        </div>
      </div>
    </div>
  );
}
export function TableScene({ t, names }: { t: Table; names: string[] }) {
  const [detail, setDetail] = useState<number | null>(null),
    p = t.pub;
  const cards = p.events
    .slice(p.events.findLastIndex((e) => e.type === "SET_START") + 1)
    .filter((e) => e.type === "normal" || e.type === "penalty")
    .slice(-3);
  const s = detail === null ? null : p.seats[detail];
  return (
    <section className="table-stage" aria-label="카드 테이블">
      <Felt />
      <div className="community">
        <div className="stock" aria-label="공용 덱">
          <Compass />
        </div>
        {cards.map((c) => (
          <div key={c.seq} className={"face table-card " + c.type}>
            <small>{names[c.seat!]}</small>
            <b>{c.value}</b>
            <em>
              {c.index}항{c.type === "penalty" ? " · 무득점" : ""}
            </em>
          </div>
        ))}
        {p.phase === "PREDICT_WINDOW" && (
          <div className="pending-back" aria-label="공개 대기 카드">
            <Compass />
          </div>
        )}
        {!cards.length && (
          <span className="center-hint">
            {p.phase === "KEEP"
              ? "다음 세트에 쓸 카드를 고르세요"
              : p.phase === "EXCHANGE"
                ? "교환할 카드를 선택하세요"
                : p.phase === "RULE_BUILD"
                  ? "비밀 규칙을 작성하세요"
                  : p.turn !== null
                    ? names[p.turn] + "의 차례"
                    : "최종 추론"}
          </span>
        )}
      </div>
      {p.seats.map((seat) => {
        const own = seat.id === t.self.id,
          position = place(p.seats.length, seat.id, t.self.id);
        const latest = seat.entries.at(-1);
        const status =
          seat.status === "eliminated"
            ? "탈락"
            : seat.status === "ended"
              ? "수열 종료"
              : p.turn === seat.id
                ? "현재 차례"
                : seat.submitted
                  ? "제출함"
                  : p.phase === "RULE_BUILD"
                    ? seat.locked
                      ? "잠금 완료"
                      : "작성 중"
                    : p.phase === "EXCHANGE"
                      ? seat.exchangeDone
                        ? "교환 완료"
                        : `교환 ${seat.exchanged}장`
                      : "";
        return (
          <button
            data-seat={seat.id}
            key={seat.id}
            className={`score table-seat pos-${position} ${p.turn === seat.id ? "active-seat" : ""} ${seat.status}`}
            onClick={() => setDetail(seat.id)}
            aria-label={names[seat.id] + " 좌석 기록"}
          >
            {!own && seat.handCount > 0 && (
              <span className="backs" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            )}
            <Medal id={seat.id} />
            <strong>
              {names[seat.id]}
              {own && <small>나</small>}
            </strong>
            <span className="seat-balance">
              {p.series ? "세트 " : ""}
              {ticks(seat.scoreTicks)}점<span> · {seat.handCount}장</span>
            </span>
            {p.series && (
              <span className="aggregate">누적 {matchPoints(p.series.totals[seat.id])}점</span>
            )}
            {status && <em>{status}</em>}
            {latest && (
              <span className="terms">
                {latest.index}항 · {latest.kind === "skip" ? "생략" : latest.value}
                {latest.kind === "penalty" ? " 무득점" : ""}
              </span>
            )}
          </button>
        );
      })}
      {s && (
        <Dialog title={names[s.id] + "의 좌석 기록"} close={() => setDetail(null)}>
          <p>
            점수 {ticks(s.scoreTicks)} · 남은 패 {s.handCount}장 · 생략 {s.skipsLeft}회
          </p>
          <p>
            예측 적중 {s.hits} · 정상 공개 {s.normalReveals} · 무득점 {s.penaltyReveals}
          </p>
          <ol className="vector">
            {s.entries.map((e) => (
              <li key={e.index}>
                <small>{e.index}항</small>
                <b>{e.kind === "skip" ? "생략" : e.value}</b>
                {e.kind === "penalty" && <small>무득점</small>}
              </li>
            ))}
          </ol>
          {s.rule && (
            <>
              <h3>공개된 규칙</h3>
              <pre>{s.rule.source}</pre>
              <p>복잡도 {s.rule.cost}</p>
              <Vector items={s.rule.vector} />
            </>
          )}
        </Dialog>
      )}
    </section>
  );
}
export function HomeTable() {
  return (
    <div className="salon-art" aria-hidden="true">
      <Felt />
      <div className="sample-fan">
        {[3, 5, 7].map((n, i) => (
          <div className={"face sample sample-" + i} key={n} data-rank={n}>
            <span>{n}</span>
            <Compass strokeWidth={1} />
          </div>
        ))}
        <div className="sample back-sample">
          <Compass />
        </div>
      </div>
      <div className="home-chips">
        <i />
        <i />
        <i />
      </div>
    </div>
  );
}
export function SeatCrown() {
  return <Crown size={12} aria-label="방장" />;
}
export function HandTitle({ count }: { count: number }) {
  return (
    <h2>
      <Layers3 size={18} />내 손패 <small>{count}장</small>
    </h2>
  );
}
