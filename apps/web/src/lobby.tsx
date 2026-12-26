import { useState } from "react";
import { Copy, Check, Play, DoorOpen, Armchair } from "lucide-react";
import type { Client } from "./client.ts";
import { levels } from "./home.tsx";
import { Felt, place, Medal, SeatCrown } from "./table.tsx";
import { Dialog } from "./common.tsx";
export function Lobby({ client }: { client: Client }) {
  const r = client.room!,
    owner = r.selfSeat === r.ownerSeat,
    me = r.seats[r.selfSeat];
  const [copied, setCopied] = useState(false),
    [editing, setEditing] = useState<number | null>(null);
  const seat = editing === null ? null : r.seats[editing];
  return (
    <div className="lobby-room">
      <div className="page-title">
        <div>
          <span className="room-code">
            {r.version === "0.3.0"
              ? "실험 세트전 · v0.3 · 장당 4점"
              : r.version === "0.2.0"
                ? "세트전 · v0.2"
                : "단판 · v0.1"}
          </span>
          <h1>대기실</h1>
        </div>
        <button className="quiet" onClick={() => client.send("LEAVE_ROOM", {})}>
          <DoorOpen size={16} />방 나가기
        </button>
      </div>
      <section className="table-stage">
        <Felt />
        <div className="lobby-invite">
          <small>초대 코드</small>
          <b data-testid="room-code">{r.joinCode}</b>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(r.joinCode);
                setCopied(true);
              } catch {
                client.setError("초대 코드를 선택해 복사하세요.");
              }
            }}
          >
            {copied ? <Check /> : <Copy />}
            {copied ? "복사됨" : "코드 복사"}
          </button>
        </div>
        {r.seats.map((s, i) => (
          <button
            key={i}
            onClick={() => setEditing(i)}
            className={"table-seat pos-" + place(r.maxPlayers, i, r.selfSeat)}
          >
            {s ? (
              <Medal id={i} />
            ) : (
              <span className="seat-medal vacant">
                <Armchair />
              </span>
            )}
            <strong>
              {s?.name ?? "빈 좌석"} {r.ownerSeat === i && <SeatCrown />}
            </strong>
            <em>{s ? (s.ready ? "준비 완료" : "준비 중") : "자리 선택"}</em>
          </button>
        ))}
      </section>
      <div className="action-bar">
        <small>
          {r.seats.filter((s) => s?.ready).length} / {r.maxPlayers} 준비
        </small>
        <button
          className={me?.ready ? "" : "primary"}
          onClick={() => client.send("SET_READY", { ready: !me?.ready })}
        >
          {me?.ready ? "준비 취소" : "준비하기"}
        </button>
        {owner && (
          <button
            className="primary"
            disabled={!r.seats.every((s) => s?.ready)}
            onClick={() => client.send("START_MATCH", {})}
          >
            <Play size={16} />
            경기 시작
          </button>
        )}
      </div>
      {editing !== null && (
        <Dialog title={editing + 1 + "번 좌석"} close={() => setEditing(null)}>
          <p>{seat?.name ?? "빈 좌석"}</p>
          {owner && (!seat || seat.kind === "bot") && (
            <label>
              봇 배치
              <select
                value={seat?.difficulty ?? ""}
                onChange={(e) => {
                  void client.send("SET_BOT", {
                    seat: editing,
                    difficulty: (e.target.value as keyof typeof levels) || null,
                  });
                  setEditing(null);
                }}
              >
                <option value="">빈 좌석</option>
                {Object.entries(levels).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
          )}
          {!seat && (
            <button
              onClick={() => {
                void client.send("MOVE_SEAT", { seat: editing });
                setEditing(null);
              }}
            >
              이 자리로 이동
            </button>
          )}
          {owner && seat?.kind === "human" && editing !== r.selfSeat && (
            <button
              onClick={() => {
                void client.send("TRANSFER_OWNER", { seat: editing });
                setEditing(null);
              }}
            >
              방장 넘기기
            </button>
          )}
        </Dialog>
      )}
    </div>
  );
}
