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
const phaseText = {
  KEEP: "카드 유지",
  EXCHANGE: "카드 교환",
  RULE_BUILD: "규칙 작성",
  TURN_DECIDE: "차례 결정",
  PREDICT_WINDOW: "숫자 예측",
  FINAL_DEDUCTION: "최종 추론",
  FINISHED: "경기 결과",
};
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
        return e.value + "세트 종료";
      case "SET_START":
        return e.value + "세트 시작";
      case "FORFEIT_SET":
        return "세트 포기";
      case "normal":
        return `${e.index}항 · ${e.value} 공개`;
      case "penalty":
        return `${e.index}항 · ${e.value} 무득점 공개`;
      case "SKIP":
        return `${e.index}항 생략`;
      case "SCORE":
        return `점수 ${(e.ticks ?? 0) > 0 ? "+" : ""}${ticks(e.ticks ?? 0)}`;
      case "PREDICTION":
        return `${e.value} 예측 · ${e.correct ? "적중" : "실패"}`;
      case "GUESS_RULE":
      case "FINAL_GUESS":
        return `${names[e.target!]} 규칙 추론 · ${e.correct ? "정답" : "오답"}`;
      case "LOCK_RULE":
        return "규칙 잠금";
      case "EXCHANGE":
        return `카드 ${e.value}장 교환`;
      case "RESIGN":
        return "기권";
      case "END_SEQUENCE":
        return "수열 종료";
      default:
        return "상태 변경";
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
            ? `교환 ${t.self.exchangeUsed}/2회 · 최대 5장 선택 · 현재 ${selected.length}/5`
            : "교환 완료 · 다른 참가자를 기다립니다."}
        </p>
      )}
      {t.pub.phase === "KEEP" && (
        <p>
          {keep
            ? "유지 " +
              selected.length +
              "/" +
              t.pub.series!.keep +
              "장 · " +
              (20 - selected.length) +
              "장 보충 예정"
            : "다른 참가자의 선택을 기다립니다."}
        </p>
      )}
      {t.self.rule && t.pub.phase !== "KEEP" && (
        <p>
          <LockKeyhole size={14} /> <code>{t.self.rule.source}</code> · 다음 항{" "}
          <strong>{t.self.nextValue ?? "소진"}</strong>
        </p>
      )}
      <div className="hand-scroll" tabIndex={0} aria-label="내 손패 가로 탐색">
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
                aria-label={`카드 ${c.value}${match ? " · 다음 항" : ""}`}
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
            {selected.length ? selected.length + "장 유지" : "모두 반환"} 후 보충
          </button>
        )}
        {exchange && !keep && (
          <>
            <button
              disabled={!selected.length}
              onClick={() => void client.send("EXCHANGE", { cardIds: selected })}
            >
              선택 카드 교환
            </button>
            <button className="primary" onClick={() => client.send("FINISH_EXCHANGE", {})}>
              교환 완료
            </button>
          </>
        )}
        {play && chosen && (
          <button className="primary" onClick={() => client.send("PLAY", { cardId: chosen.id })}>
            카드 {chosen.value} 공개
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
          {client.room!.seats[turn]?.name}의 {t.pub.seats[turn].nextIndex}번째 항
          {t.pub.phase === "PREDICT_WINDOW" ? " · 예측 접수 중" : ""}
        </p>
      )}
      {t.pub.phase === "FINAL_DEDUCTION" && t.pub.series && (
        <p>
          비공개 동시 추론 · 정답 +{t.pub.series.success}점 · 오답 {t.pub.series.failure}점 · 포기
          0점
        </p>
      )}
      {me.submitted && <p role="status">제출 완료</p>}
      {legal.includes("PREDICT") && (
        <form
          className="prediction"
          onSubmit={(e) => {
            e.preventDefault();
            void client.send("PREDICT", { value: Number(value) });
          }}
        >
          <label>
            예측할 숫자
            <input
              type="number"
              required
              min="0"
              max="99"
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </label>
          <button className="primary">예측 제출</button>
        </form>
      )}
      <div className="buttons">
        {legal.includes("PASS_PREDICTION") && (
          <button onClick={() => client.send("PASS_PREDICTION", {})}>예측 포기</button>
        )}
        {legal.includes("END_TURN") && (
          <button onClick={() => client.send("END_TURN", {})}>한 장으로 차례 마치기</button>
        )}
        {legal.includes("FORFEIT_SET") && (
          <button
            onClick={() => {
              if (window.confirm("이번 세트를 최하위로 마치고 순위 보상을 포기할까요?"))
                void client.send("FORFEIT_SET", {});
            }}
          >
            세트 포기
          </button>
        )}
        {legal.includes("SKIP") && (
          <button onClick={() => client.send("SKIP", {})}>
            항 생략 (−{t.pub.rules.skipCosts[t.pub.rules.skipCosts.length - me.skipsLeft]}점)
          </button>
        )}
        {legal.includes("END_SEQUENCE") && (
          <button onClick={() => setModal("end")}>수열 종료</button>
        )}
        {(legal.includes("GUESS_RULE") || legal.includes("SUBMIT_FINAL_GUESS")) && (
          <button onClick={() => setModal("guess")}>규칙 추론</button>
        )}
        {legal.includes("PASS_FINAL_GUESS") && (
          <button onClick={() => client.send("PASS_FINAL_GUESS", {})}>최종 추론 포기</button>
        )}
      </div>
      {modal === "guess" && <Guess client={client} t={t} close={() => setModal(null)} />}
      {modal === "end" && (
        <Dialog title="수열을 종료할까요?" close={() => setModal(null)}>
          <p>이후 카드 공개와 숫자 예측이 끝납니다. 규칙 추론은 계속할 수 있습니다.</p>
          <button
            className="primary wide"
            onClick={() => {
              setModal(null);
              void client.send("END_SEQUENCE", {});
            }}
          >
            종료 확정
          </button>
        </Dialog>
      )}
    </section>
  );
}
export function MatchScreen({ client, t }: { client: Client; t: Table }) {
  const r = client.room!,
    p = t.pub,
    names = r.seats.map((s) => s?.name ?? "빈 좌석");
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
            {p.rulesetVersion === "0.3.0" ? "실험 세트전 · v0.3 · 장당 4점" : "친선 테이블"} /{" "}
            {r.joinCode}
          </span>
          {p.series && (
            <p className="aggregate">
              세트 {p.series.number}/{p.series.sets} · 라운드 {p.series.round}/{p.series.rounds} ·
              선공 {names[p.series.first]}
            </p>
          )}
          <h1>{phaseText[p.phase]}</h1>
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
          <summary>세트별 순위 · {p.series.history.length}세트 완료</summary>
          {p.series.history.map((h, index) => (
            <p key={index}>
              {index + 1}세트 ·{" "}
              {h.ranking
                .flatMap((group, k) =>
                  group.map(
                    (i) =>
                      1 +
                      h.ranking.slice(0, k).flat().length +
                      "위 " +
                      names[i] +
                      " (" +
                      ticks(h.scores[i]) +
                      "점, 매치 " +
                      (h.points[i] > 0 ? "+" : "") +
                      matchPoints(h.points[i]) +
                      ")",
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
            {p.result.winners.map((id) => names[id]).join(" · ")}{" "}
            {p.result.winners.length > 1 ? "공동 " : ""}우승
          </h2>
          <p>
            {{ score: "점수 순위", deduction: "최종 추론", survivor: "최후 생존" }[p.result.reason]}
            로 경기가 끝났습니다.
          </p>
          <ol>
            {p.result.ranking.map((group, i) => (
              <li key={i}>
                {1 + p.result!.ranking.slice(0, i).flat().length}위 ·{" "}
                {group.map((id) => names[id]).join(", ")}
              </li>
            ))}
          </ol>
          <div className="buttons">
            {r.ownerSeat === r.selfSeat ? (
              <button className="primary" onClick={() => client.send("RETURN_LOBBY", {})}>
                재대전 로비로
              </button>
            ) : (
              <span>방장이 로비로 돌아가면 재대전할 수 있습니다.</span>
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
              리플레이 보기
            </button>
          </div>
        </section>
      )}
      <TableScene t={t} names={names} />
      <div className="transfer-receipt" aria-live="polite" aria-atomic="true">
        {transfers.length > 0 && (
          <>
            <strong>최근 예측 적중</strong>
            {transfers.map((move) => (
              <span key={move.target}>
                {names[move.seat]} → {names[move.target]} · {ticks(move.ticks)}점 이동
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
              규칙 작성실 열기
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
          경기 기록
        </button>
        {!p.result && t.self.legalActions.includes("RESIGN") && (
          <button className="quiet" onClick={() => setResign(true)}>
            매치 기권하기
          </button>
        )}
      </div>
      <div className="flight-layer" aria-hidden="true" />
      {p.phase === "RULE_BUILD" && !t.self.rule && (
        <Dialog open={writing} title="규칙 작성실" close={() => setWriting(false)}>
          <Editor client={client} t={t} />
        </Dialog>
      )}
      {journal && (
        <Dialog title="경기 기록" close={() => setJournal(false)}>
          <Log events={p.events} names={names} />
        </Dialog>
      )}
      {resign && !p.result && (
        <Dialog title="경기를 기권할까요?" close={() => setResign(false)}>
          <p>즉시 탈락하며 되돌릴 수 없습니다.</p>
          <button
            onClick={() => {
              setResign(false);
              void client.send("RESIGN", {});
            }}
          >
            기권 확정
          </button>
        </Dialog>
      )}
      {replay && (
        <Dialog title="리플레이" close={() => setReplay(null)}>
          <Log events={replay} names={names} />
        </Dialog>
      )}
    </div>
  );
}
