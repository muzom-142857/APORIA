import { msg } from "./i18n.ts";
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
    <section className="table-stage" aria-label={msg("table")}>
      <Felt />
      <div className="community">
        <div className="stock" aria-label={msg("deck")}>
          <Compass />
        </div>
        {cards.map((c) => (
          <div key={c.seq} className={"face table-card " + c.type}>
            <small>{names[c.seat!]}</small>
            <b>{c.value}</b>
            <em>
              {msg("term", c.index)}
              {c.type === "penalty" ? msg("noPtsSuffix") : ""}
            </em>
          </div>
        ))}
        {p.phase === "PREDICT_WINDOW" && (
          <div className="pending-back" aria-label={msg("pending")}>
            <Compass />
          </div>
        )}
        {!cards.length && (
          <span className="center-hint">
            {p.phase === "KEEP"
              ? msg("keepHint")
              : p.phase === "EXCHANGE"
                ? msg("tradeHint")
                : p.phase === "RULE_BUILD"
                  ? msg("buildHint")
                  : p.turn !== null
                    ? msg("turn", names[p.turn])
                    : msg("final")}
          </span>
        )}
      </div>
      {p.seats.map((seat) => {
        const own = seat.id === t.self.id,
          position = place(p.seats.length, seat.id, t.self.id);
        const latest = seat.entries.at(-1);
        const status =
          seat.status === "eliminated"
            ? msg("out")
            : seat.status === "ended"
              ? msg("endedEvent")
              : p.turn === seat.id
                ? msg("current")
                : seat.submitted
                  ? msg("sent")
                  : p.phase === "RULE_BUILD"
                    ? seat.locked
                      ? msg("lockedShort")
                      : msg("writing")
                    : p.phase === "EXCHANGE"
                      ? seat.exchangeDone
                        ? msg("tradedShort")
                        : msg("exchanged", seat.exchanged)
                      : "";
        return (
          <button
            data-seat={seat.id}
            key={seat.id}
            className={`score table-seat pos-${position} ${p.turn === seat.id ? "active-seat" : ""} ${seat.status}`}
            onClick={() => setDetail(seat.id)}
            aria-label={msg("historyOf", names[seat.id])}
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
              <span className="seat-name">{names[seat.id]}</span>
              {own && <small>{msg("you")}</small>}
            </strong>
            <span className="seat-balance">
              {p.series ? msg("setPrefix") : ""}
              {ticks(seat.scoreTicks)}
              {msg("pts")}
              <span className="seat-hand">{msg("seatHand", seat.handCount)}</span>
            </span>
            {p.series && (
              <span className="aggregate">
                {msg("total")} {matchPoints(p.series.totals[seat.id])}
                <span className="match-unit">{msg("pts")}</span>
              </span>
            )}
            {status && <em>{status}</em>}
            {latest && (
              <span className="terms">
                {msg("term", latest.index)} · {latest.kind === "skip" ? msg("skip") : latest.value}
                {latest.kind === "penalty" ? msg("penaltySuffix") : ""}
              </span>
            )}
          </button>
        );
      })}
      {s && (
        <Dialog title={msg("detailOf", names[s.id])} close={() => setDetail(null)}>
          <p>{msg("seatStats", ticks(s.scoreTicks), s.handCount, s.skipsLeft)}</p>
          <p>{msg("revealStats", s.hits, s.normalReveals, s.penaltyReveals)}</p>
          <ol className="vector">
            {s.entries.map((e) => (
              <li key={e.index}>
                <small>{msg("term", e.index)}</small>
                <b>{e.kind === "skip" ? msg("skip") : e.value}</b>
                {e.kind === "penalty" && <small>{msg("penalty")}</small>}
              </li>
            ))}
          </ol>
          {s.rule && (
            <>
              <h3>{msg("revealedRule")}</h3>
              <pre>{s.rule.source}</pre>
              <p>
                {msg("complexity")} {s.rule.cost}
              </p>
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
  return <Crown size={12} aria-label={msg("host")} />;
}
export function HandTitle({ count }: { count: number }) {
  return (
    <h2>
      <Layers3 size={18} />
      {msg("hand")} <small>{count === 1 ? msg("oneCard") : msg("cards", count)}</small>
    </h2>
  );
}
