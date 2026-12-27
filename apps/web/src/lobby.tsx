import { msg, seatName } from "./i18n.ts";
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
              ? msg("experimentalBadge")
              : r.version === "0.2.0"
                ? msg("sets")
                : msg("classic")}
          </span>
          <h1>{msg("lobby")}</h1>
        </div>
        <button className="quiet" onClick={() => client.send("LEAVE_ROOM", {})}>
          <DoorOpen size={16} />
          {msg("leave")}
        </button>
      </div>
      <section className="table-stage">
        <Felt />
        <div className="lobby-invite">
          <small>{msg("invite")}</small>
          <b data-testid="room-code">{r.joinCode}</b>
          <button
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(r.joinCode);
                setCopied(true);
              } catch {
                client.setError("COPY");
              }
            }}
          >
            {copied ? <Check /> : <Copy />}
            {copied ? msg("copied") : msg("copy")}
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
              {seatName(s, i)} {r.ownerSeat === i && <SeatCrown />}
            </strong>
            <em>{s ? (s.ready ? msg("ready") : msg("waiting")) : msg("takeSeat")}</em>
          </button>
        ))}
      </section>
      <div className="action-bar">
        <small>
          {r.seats.filter((s) => s?.ready).length} / {r.maxPlayers} {msg("readyCount")}
        </small>
        <button
          className={me?.ready ? "" : "primary"}
          onClick={() => client.send("SET_READY", { ready: !me?.ready })}
        >
          {me?.ready ? msg("unready") : msg("readyUp")}
        </button>
        {owner && (
          <button
            className="primary"
            disabled={!r.seats.every((s) => s?.ready)}
            onClick={() => client.send("START_MATCH", {})}
          >
            <Play size={16} />
            {msg("start")}
          </button>
        )}
      </div>
      {editing !== null && (
        <Dialog title={msg("seat", editing + 1)} close={() => setEditing(null)}>
          <p>{seatName(seat, editing)}</p>
          {owner && (!seat || seat.kind === "bot") && (
            <label>
              {msg("assignBot")}{" "}
              <select
                value={seat?.difficulty ?? ""}
                onChange={(e) => {
                  void client.send("SET_BOT", {
                    seat: editing,
                    difficulty: (e.target.value as keyof ReturnType<typeof levels>) || null,
                  });
                  setEditing(null);
                }}
              >
                <option value="">{msg("empty")}</option>
                {Object.entries(levels()).map(([k, v]) => (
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
              {msg("move")}
            </button>
          )}
          {owner && seat?.kind === "human" && editing !== r.selfSeat && (
            <button
              onClick={() => {
                void client.send("TRANSFER_OWNER", { seat: editing });
                setEditing(null);
              }}
            >
              {msg("hostTransfer")}
            </button>
          )}
        </Dialog>
      )}
    </div>
  );
}
