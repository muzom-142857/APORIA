import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import type { PlayerView } from "@aporia/game-engine";
import type { LobbyState, Input, Settings } from "@aporia/protocol";

type Wire = { matchId: string; revision: number; phaseToken: number };
type Public = PlayerView["public"] & Wire;
type Self = PlayerView["self"] & Wire;
export type Table = { pub: Public; self: Self; initialDeal: boolean };
const errors: Record<string, string> = {
  NOT_FOUND: "방을 찾을 수 없습니다. 초대 코드를 확인하세요.",
  ROOM_FULL: "입장할 수 있는 빈 좌석이 없습니다.",
  STALE_PHASE: "경기 단계가 바뀌었습니다. 현재 화면에서 다시 선택하세요.",
  RATE_LIMIT: "잠시 뒤 다시 시도하세요.",
  FIRST_CARD: "첫 항에 해당하는 카드가 필요합니다.",
  NOT_READY: "모든 좌석의 준비가 필요합니다.",
};
export async function api<T>(path: string, body?: unknown): Promise<T> {
  const res = await fetch(
    path,
    body === undefined
      ? {}
      : {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        },
  );
  const data = await res.json();
  if (!res.ok) throw new Error(errors[data.code] ?? data.safeMessage ?? "요청에 실패했습니다.");
  return data;
}
type Send = <T extends Input["type"]>(
  type: T,
  payload: Extract<Input, { type: T }>["payload"],
) => Promise<void>;
export function useGame() {
  const [socket] = useState(() => io({ autoConnect: false, transports: ["websocket"] }));
  const [room, setRoom] = useState<LobbyState | null>(null),
    [table, setTable] = useState<Table | null>(null);
  const [connected, setConnected] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const active = useRef<LobbyState | null>(null),
    pair = useRef<Table | null>(null),
    locked = useRef(false);
  const saved = "aporia.room";
  function select(r: LobbyState | null) {
    if (active.current?.matchId !== r?.matchId) {
      pair.current = null;
      setTable(null);
    }
    active.current = r;
    setRoom(r);
    if (r) sessionStorage.setItem(saved, r.joinCode);
    else sessionStorage.removeItem(saved);
  }
  useEffect(() => {
    let alive = true,
      pending: Public | null = null;
    let dealFor: string | null = null;
    const off = () => {
      setConnected(false);
      dealFor = null;
      pending = null;
      pair.current = null;
      setTable(null);
    };
    const on = () => setConnected(true);
    const lobby = (r: LobbyState) => {
      if (r.roomId === active.current?.roomId && r.revision >= active.current.revision) {
        if (!active.current.matchId && r.matchId) dealFor = r.matchId;
        select(r);
      }
    };
    const pub = (p: Public) => {
      if (p.matchId === active.current?.matchId && p.revision >= (pair.current?.pub.revision ?? -1))
        pending = p;
    };
    const self = (s: Self) => {
      if (
        !pending ||
        s.matchId !== active.current?.matchId ||
        pending.matchId !== s.matchId ||
        s.revision !== pending.revision
      )
        return;
      const snapshot = { pub: pending, self: s, initialDeal: dealFor === s.matchId };
      dealFor = null;
      pair.current = snapshot;
      setTable(snapshot);
      pending = null;
    };
    const removed = (message: { roomId: string }) => {
      if (message.roomId === active.current?.roomId) select(null);
    };
    const unavailable = (cause: Error) => {
      if (cause.message === "UNAUTHENTICATED") {
        select(null);
        setError("게스트 세션이 만료되었습니다. 다시 입장하세요.");
      }
    };
    const gap = (message: { matchId: string; event: { seq: number } }) => {
      const snap = pair.current?.pub;
      if (snap && message.matchId === snap.matchId && message.event.seq > snap.eventSeq + 1)
        socket.emit("COMMAND", {
          requestId: crypto.randomUUID(),
          matchId: snap.matchId,
          phaseToken: snap.phaseToken,
          type: "RESYNC",
          payload: { lastEventSeq: snap.eventSeq },
        });
    };
    socket
      .on("MATCH_EVENT", gap)
      .on("LOBBY_LEFT", removed)
      .on("connect_error", unavailable)
      .on("connect", on)
      .on("disconnect", off)
      .on("LOBBY_STATE", lobby)
      .on("STATE_PUBLIC", pub)
      .on("STATE_SELF", self);
    const code = sessionStorage.getItem(saved);
    if (code)
      void api<LobbyState>("/api/rooms/" + encodeURIComponent(code))
        .then((r) => {
          if (!alive) return;
          if (r.selfSeat < 0) {
            select(null);
            return;
          }
          select(r);
          socket.connect();
        })
        .catch(() => {
          if (alive) {
            select(null);
            setError("이전 방에 다시 연결할 수 없습니다.");
          }
        });
    return () => {
      alive = false;
      socket
        .off("MATCH_EVENT", gap)
        .off("LOBBY_LEFT", removed)
        .off("connect_error", unavailable)
        .off("connect", on)
        .off("disconnect", off)
        .off("LOBBY_STATE", lobby)
        .off("STATE_PUBLIC", pub)
        .off("STATE_SELF", self);
      socket.disconnect();
    };
  }, [socket]);
  async function task(fn: () => Promise<void>) {
    if (locked.current) return;
    locked.current = true;
    setBusy(true);
    setError("");
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "연결을 확인하세요.");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  async function emit(input: object) {
    if (!socket.connected) throw new Error("서버에 다시 연결한 뒤 시도하세요.");
    const ack = await socket
      .timeout(6000)
      .emitWithAck("COMMAND", { ...input, requestId: crypto.randomUUID() })
      .catch(() => {
        socket.disconnect().connect();
        throw new Error("응답이 지연되어 현재 상태를 다시 불러옵니다.");
      });
    if (!ack.ok) throw new Error(errors[ack.code] ?? ack.safeMessage);
  }
  async function enter(name: string, settings: Settings | string) {
    await task(async () => {
      const g = await api<{ name: string }>("/api/session", { name });
      localStorage.setItem("aporia.name", g.name);
      if (!socket.connected)
        await new Promise<void>((resolve, reject) => {
          const done = () => {
            clearTimeout(timer);
            socket.off("connect", success).off("connect_error", failure);
          };
          const success = () => {
              done();
              resolve();
            },
            failure = () => {
              done();
              reject(new Error("서버에 연결하지 못했습니다."));
            };
          const timer = setTimeout(failure, 6000);
          socket.once("connect", success).once("connect_error", failure).connect();
        });
      if (typeof settings !== "string") {
        select(await api<LobbyState>("/api/rooms", settings));
        return;
      }
      const r = await api<LobbyState>("/api/rooms/" + encodeURIComponent(settings));
      select(r);
      try {
        await emit({ roomId: r.roomId, type: "JOIN_ROOM", payload: { joinCode: settings } });
      } catch (e) {
        select(null);
        throw e;
      }
    });
  }
  const send: Send = async (type, payload) =>
    task(async () => {
      const r = active.current;
      if (!r) return;
      const isLobby = [
        "LEAVE_ROOM",
        "SET_READY",
        "SET_BOT",
        "START_MATCH",
        "RETURN_LOBBY",
        "MOVE_SEAT",
        "TRANSFER_OWNER",
      ].includes(type);
      const wire = isLobby
        ? { roomId: r.roomId }
        : { matchId: r.matchId, phaseToken: pair.current?.pub.phaseToken };
      await emit({ ...wire, type, payload });
      if (type === "LEAVE_ROOM") select(null);
    });
  return { room, table, connected, busy, error, setError, enter, send, task };
}
export type Client = ReturnType<typeof useGame>;
