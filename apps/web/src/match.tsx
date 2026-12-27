import { msg, seatName } from "./i18n.ts";
import { Playtest } from "./playtest.tsx";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Clock3, LockKeyhole, Trophy, History, PenLine, ScrollText } from "lucide-react";
import type { Client, Table } from "./client.ts";
import { api } from "./client.ts";
import { matchPoints, Dialog, ticks } from "./common.tsx";
import { Editor, Guess } from "./editor.tsx";
import { TableScene, HandTitle } from "./table.tsx";
import { lastTransfer } from "./table-effects.ts";
import { useTableMotion } from "./motion.ts";
const phaseText = () => ({
  KEEP: msg("keep"),
  EXCHANGE: msg("exchange"),
  RULE_BUILD: msg("build"),
  TURN_DECIDE: msg("decide"),
  PREDICT_WINDOW: msg("predictPhase"),
  FINAL_DEDUCTION: msg("final"),
  FINISHED: msg("results"),
});
function Timer({ deadline }: { deadline: number | null }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(i);
  }, []);
  if (!deadline) return null;
  const n = Math.max(0, Math.ceil((deadline - now) / 1000));
  return (
    <span className="timer">
      <Clock3 />
      {Math.floor(n / 60)}:{String(n % 60).padStart(2, "0")}
    </span>
  );
}
function Log({ events, names }: { events: Table["pub"]["events"]; names: string[] }) {
  const label = (e: (typeof events)[number]) => {
    switch (e.type) {
      case "SET_END":
        return msg("setClosed", e.value);
      case "SET_START":
        return msg("setOpened", e.value);
      case "FORFEIT_SET":
        return msg("forfeited");
      case "normal":
        return msg("revealed", e.index, e.value);
      case "penalty":
        return msg("forced", e.index, e.value);
      case "SKIP":
        return msg("skipped", e.index);
      case "SCORE":
        return msg("scoreEvent", ((e.ticks ?? 0) > 0 ? "+" : "") + ticks(e.ticks ?? 0));
      case "PREDICTION":
        return msg(e.correct ? "hit" : "miss", e.value);
      case "GUESS_RULE":
      case "FINAL_GUESS":
        return msg(e.correct ? "solved" : "wrong", names[e.target!]);
      case "LOCK_RULE":
        return msg("lockedEvent");
      case "EXCHANGE":
        return msg("traded", e.value);
      case "RESIGN":
        return msg("resigned");
      case "END_SEQUENCE":
        return msg("endedEvent");
      default:
        return msg("changed");
    }
  };
  return (
    <ol className="log">
      {[...events].reverse().map((e) => (
        <li key={e.seq}>
          <small>{e.seq}</small>
          <span>
            {names[e.seat!] ?? ""} · {label(e)}
          </span>
        </li>
      ))}
    </ol>
  );
}
function Hand({ client, t }: { client: Client; t: Table }) {
  const [ids, setIds] = useState<string[]>([]);
  const legal = t.self.legalActions,
    keep = legal.includes("KEEP"),
    exchange = legal.includes("EXCHANGE") || keep,
    play = legal.includes("PLAY");
  const hand = t.self.hand.slice().sort((a, b) => a.value - b.value || a.id.localeCompare(b.id));
  const selected = ids.filter((id) => hand.some((c) => c.id === id));
  const matching = hand.filter((c) => String(c.value) === t.self.nextValue);
  const chosen = matching.find((c) => selected.includes(c.id)) ?? matching[0];
  return (
    <section id="hand" className="hand player-hand">
      <HandTitle count={hand.length} />
      {t.pub.phase === "EXCHANGE" && (
        <p>
          {exchange
            ? msg("exchangeProgress", t.self.exchangeUsed, selected.length)
            : msg("waitExchange")}
        </p>
      )}
      {t.pub.phase === "KEEP" && (
        <p>
          {keep
            ? msg("keepProgress", selected.length, t.pub.series!.keep, 20 - selected.length)
            : msg("waitOthers")}
        </p>
      )}
      {t.self.rule && t.pub.phase !== "KEEP" && (
        <p>
          <LockKeyhole size={14} /> <code>{t.self.rule.source}</code> {msg("nextLabel")}{" "}
          <strong>{t.self.nextValue ?? msg("exhausted")}</strong>
        </p>
      )}
      <div className="hand-scroll" tabIndex={0} aria-label={msg("scrollHand")}>
        <div className="cards hand-fan">
          {hand.map((c, i) => {
            const offset = hand.length > 1 ? (i / (hand.length - 1) - 0.5) * 2 : 0;
            const match = String(c.value) === t.self.nextValue,
              pressed = exchange ? selected.includes(c.id) : play && chosen?.id === c.id;
            return (
              <button
                key={c.id}
                data-card-id={c.id}
                data-rank={c.value}
                style={
                  {
                    "--angle": offset * 8 + "deg",
                    "--arc": offset * offset * 13 + "px",
                  } as CSSProperties
                }
                className={"number-card " + (match ? "matches " : "") + (pressed ? "picked" : "")}
                disabled={
                  !(exchange || (play && match)) ||
                  (exchange && !pressed && selected.length >= (keep ? t.pub.series!.keep : 5))
                }
                aria-label={msg(match ? "matchingCard" : "card", c.value)}
                aria-pressed={pressed}
                onClick={() =>
                  setIds(
                    exchange
                      ? pressed
                        ? selected.filter((id) => id !== c.id)
                        : [...selected, c.id]
                      : [c.id],
                  )
                }
              >
                <span>{c.value}</span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="buttons">
        {keep && (
          <button className="primary" onClick={() => client.send("KEEP", { cardIds: selected })}>
            {selected.length ? msg("keepRefill", selected.length) : msg("resetHand")}
          </button>
        )}
        {exchange && !keep && (
          <>
            <button
              disabled={!selected.length}
              onClick={() => void client.send("EXCHANGE", { cardIds: selected })}
            >
              {msg("exchangeSelected")}
            </button>
            <button className="primary" onClick={() => client.send("FINISH_EXCHANGE", {})}>
              {msg("exchangeDone")}
            </button>
          </>
        )}
        {play && chosen && (
          <button className="primary" onClick={() => client.send("PLAY", { cardId: chosen.id })}>
            {msg("playCard", chosen.value)}
          </button>
        )}
      </div>
    </section>
  );
}
function Actions({ client, t }: { client: Client; t: Table }) {
  const [value, setValue] = useState(""),
    [modal, setModal] = useState<"guess" | "end" | null>(null);
  const legal = t.self.legalActions,
    turn = t.pub.turn,
    me = t.pub.seats[t.self.id];
  return (
    <section id="decide" className="turn-controls">
      {turn !== null && (
        <p>
          {msg("turnTerm", seatName(client.room!.seats[turn], turn), t.pub.seats[turn].nextIndex)}
          {t.pub.phase === "PREDICT_WINDOW" ? msg("openPredictions") : ""}
        </p>
      )}
      {t.pub.phase === "FINAL_DEDUCTION" && t.pub.series && (
        <p>{msg("finalStakes", t.pub.series.success, t.pub.series.failure)}</p>
      )}
      {me.submitted && <p role="status">{msg("submitted")}</p>}
      {legal.includes("PREDICT") && (
        <form
          className="prediction"
          onSubmit={(e) => {
            e.preventDefault();
            void client.send("PREDICT", { value: Number(value) });
          }}
        >
          <label>
            {msg("predictField")}{" "}
            <input
              type="number"
              required
              min="0"
              max="99"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
          <button className="primary">{msg("predict")}</button>
        </form>
      )}
      <div className="buttons">
        {legal.includes("PASS_PREDICTION") && (
          <button onClick={() => client.send("PASS_PREDICTION", {})}>
            {msg("passPrediction")}
          </button>
        )}
        {legal.includes("END_TURN") && (
          <button onClick={() => client.send("END_TURN", {})}>{msg("finishTurn")}</button>
        )}
        {legal.includes("FORFEIT_SET") && (
          <button
            onClick={() => {
              if (window.confirm(msg("forfeitPrompt"))) void client.send("FORFEIT_SET", {});
            }}
          >
            {msg("forfeit")}
          </button>
        )}
        {legal.includes("SKIP") && (
          <button onClick={() => client.send("SKIP", {})}>
            {msg("skipCost", t.pub.rules.skipCosts[t.pub.rules.skipCosts.length - me.skipsLeft])}
          </button>
        )}
        {legal.includes("END_SEQUENCE") && (
          <button onClick={() => setModal("end")}>{msg("end")}</button>
        )}
        {(legal.includes("GUESS_RULE") || legal.includes("SUBMIT_FINAL_GUESS")) && (
          <button onClick={() => setModal("guess")}>{msg("deduce")}</button>
        )}
        {legal.includes("PASS_FINAL_GUESS") && (
          <button onClick={() => client.send("PASS_FINAL_GUESS", {})}>{msg("passFinal")}</button>
        )}
      </div>
      {modal === "guess" && <Guess client={client} t={t} close={() => setModal(null)} />}
      {modal === "end" && (
        <Dialog title={msg("endTitle")} close={() => setModal(null)}>
          <p>{msg("endCopy")}</p>
          <button
            className="primary wide"
            onClick={() => {
              setModal(null);
              void client.send("END_SEQUENCE", {});
            }}
          >
            {msg("endConfirm")}
          </button>
        </Dialog>
      )}
    </section>
  );
}
export function MatchScreen({ client, t }: { client: Client; t: Table }) {
  const r = client.room!,
    p = t.pub,
    names = r.seats.map(seatName);
  const [replay, setReplay] = useState<Table["pub"]["events"] | null>(null),
    [resign, setResign] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const [writing, setWriting] = useState(false),
    [journal, setJournal] = useState(false);
  useEffect(() => {
    if (p.phase !== "RULE_BUILD") setWriting(false);
  }, [p.phase]);
  const transfers = useMemo(
    () => lastTransfer(p.events.slice(p.events.findLastIndex((e) => e.type === "SET_START") + 1)),
    [p.events],
  );
  useTableMotion(root, t);
  return (
    <div ref={root} className="game-room" data-revision={p.revision}>
      <div className="page-title">
        <div>
          <span className="room-code">
            {r.quick ? (
              r.quick === "ai" ? (
                msg("practice")
              ) : (
                msg("startedQuick")
              )
            ) : (
              <>
                {p.rulesetVersion === "0.3.0" ? msg("experimentalBadge") : msg("friendly")} /{" "}
                {r.joinCode}
              </>
            )}
          </span>
          {p.series && (
            <p className="aggregate">
              {msg(
                "progress",
                p.series.number,
                p.series.sets,
                p.series.round,
                p.series.rounds,
                names[p.series.first],
              )}
            </p>
          )}
          <h1>{phaseText()[p.phase]}</h1>
        </div>
        <Timer deadline={p.deadline} />
      </div>
      <Playtest t={t} />
      {p.series && p.series.history.length > 0 && (
        <details
          className="set-ledger"
          key={p.series.number + "-" + p.phase}
          open={p.phase === "KEEP" || !!p.result}
        >
          <summary>{msg("standings", p.series.history.length)}</summary>
          {p.series.history.map((h, index) => (
            <p key={index}>
              {msg("setN", index + 1)} ·{" "}
              {h.ranking
                .flatMap((group, k) =>
                  group.map((i) =>
                    msg(
                      "setRank",
                      1 + h.ranking.slice(0, k).flat().length,
                      names[i],
                      ticks(h.scores[i]),
                      (h.points[i] > 0 ? "+" : "") + matchPoints(h.points[i]),
                    ),
                  ),
                )
                .join(" · ")}
            </p>
          ))}
        </details>
      )}
      {p.result && (
        <section className="panel result">
          <Trophy />
          <h2>
            {msg(
              p.result.winners.length > 1 ? "draw" : "winner",
              p.result.winners.map((id) => names[id]).join(" · "),
            )}
          </h2>
          <p>
            {msg(
              p.result.reason === "score"
                ? "byScore"
                : p.result.reason === "deduction"
                  ? "byDeduction"
                  : "survivor",
            )}
          </p>
          <ol>
            {p.result.ranking.map((group, i) => (
              <li key={i}>
                {msg("rank", 1 + p.result!.ranking.slice(0, i).flat().length)} ·{" "}
                {group.map((id) => names[id]).join(", ")}
              </li>
            ))}
          </ol>
          <div className="buttons">
            {r.quick ? (
              <button className="primary" onClick={client.home}>
                {msg("goHome")}
              </button>
            ) : r.ownerSeat === r.selfSeat ? (
              <button className="primary" onClick={() => client.send("RETURN_LOBBY", {})}>
                {msg("rematch")}
              </button>
            ) : (
              <span>{msg("waitHost")}</span>
            )}
            <button
              onClick={() =>
                client.task(async () => {
                  const data = await api<{ events: Table["pub"]["events"] }>(
                    "/api/matches/" + p.matchId + "/replay",
                  );
                  setReplay(data.events);
                })
              }
            >
              <History size={16} />
              {msg("viewReplay")}
            </button>
          </div>
        </section>
      )}
      <TableScene t={t} names={names} />
      <div className="transfer-receipt" aria-live="polite" aria-atomic="true">
        {transfers.length > 0 && (
          <>
            <strong>{msg("lastHit")}</strong>
            {transfers.map((move) => (
              <span key={move.target}>
                {names[move.seat]} → {names[move.target]} · {msg("transfer", ticks(move.ticks))}
              </span>
            ))}
          </>
        )}
      </div>
      {!p.result && (
        <div className="player-station">
          <Hand key={p.series?.number + "-" + (p.phase === "KEEP")} client={client} t={t} />
          {p.phase === "RULE_BUILD" && !t.self.rule && (
            <button className="primary" onClick={() => setWriting(true)}>
              <PenLine size={16} />
              {msg("openEditor")}
            </button>
          )}
          {!["EXCHANGE", "RULE_BUILD"].includes(p.phase) && (
            <Actions key={p.token} client={client} t={t} />
          )}
        </div>
      )}
      <div className="table-tools">
        <button className="quiet" onClick={() => setJournal(true)}>
          <ScrollText size={16} />
          {msg("log")}
        </button>
        {!p.result && t.self.legalActions.includes("RESIGN") && (
          <button className="quiet" onClick={() => setResign(true)}>
            {msg("resign")}
          </button>
        )}
      </div>
      <div className="flight-layer" aria-hidden="true" />
      {p.phase === "RULE_BUILD" && !t.self.rule && (
        <Dialog open={writing} title={msg("editor")} close={() => setWriting(false)}>
          <Editor client={client} t={t} />
        </Dialog>
      )}
      {journal && (
        <Dialog title={msg("log")} close={() => setJournal(false)}>
          <Log events={p.events} names={names} />
        </Dialog>
      )}
      {resign && !p.result && (
        <Dialog title={msg("resignTitle")} close={() => setResign(false)}>
          <p>{msg("resignCopy")}</p>
          <button
            onClick={() => {
              setResign(false);
              void client.send("RESIGN", {});
            }}
          >
            {msg("resignConfirm")}
          </button>
        </Dialog>
      )}
      {replay && (
        <Dialog title={msg("replay")} close={() => setReplay(null)}>
          <Log events={replay} names={names} />
        </Dialog>
      )}
    </div>
  );
}
