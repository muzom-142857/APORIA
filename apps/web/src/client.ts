import { useEffect, useRef, useState } from "react";
import { io } from "socket.io-client";
import type { PlayerView } from "@aporia/game-engine";
import type { QuickState, QuickCommand, LobbyState, Input, Settings } from "@aporia/protocol";

type Wire = { matchId: string; revision: number; phaseToken: number };
type Public = PlayerView["public"] & Wire;
type Self = PlayerView["self"] & Wire;
export type Table = { pub: Public; self: Self; initialDeal: boolean };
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
  if (!res.ok) throw new Error(data.code ?? "INTERNAL");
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
  const marker = "aporia.quick";
  const [quick, setQuick] = useState<QuickState | { status: "connecting" } | null>(() =>
    sessionStorage.getItem(marker) ? { status: "connecting" } : null,
  );
  const offset = useRef(0);
  function clearQuick() {
    sessionStorage.removeItem(marker);
    setQuick(null);
  }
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
    const on = () => {
      setConnected(true);
      if (sessionStorage.getItem(marker))
        void queueCommand({ type: "SYNC" }).catch((e) => {
          if (e.message === "MATCH_STARTED") clearQuick();
          setError(e.message);
        });
    };
    const update = (s: QuickState) => {
      if (!sessionStorage.getItem(marker)) return;
      if (s.status === "cancelled") sessionStorage.removeItem(marker);
      else {
        if (s.status !== "connecting") offset.current = Date.now() - s.now;
        sessionStorage.setItem(marker, s.ticket);
      }
      setQuick(s);
    };
    const lobby = (r: LobbyState) => {
      if (r.quickTicket && r.quickTicket === sessionStorage.getItem(marker)) {
        dealFor = r.matchId;
        select(r);
        clearQuick();
        return;
      }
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
        clearQuick();
        setError("UNAUTHENTICATED");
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
      .on("QUICK_STATE", update)
      .on("MATCH_EVENT", gap)
      .on("LOBBY_LEFT", removed)
      .on("connect_error", unavailable)
      .on("connect", on)
      .on("disconnect", off)
      .on("LOBBY_STATE", lobby)
      .on("STATE_PUBLIC", pub)
      .on("STATE_SELF", self);
    const code = sessionStorage.getItem(saved);
    if (!code && sessionStorage.getItem(marker)) socket.connect();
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
            setError("RESTORE");
          }
        });
    return () => {
      alive = false;
      socket
        .off("QUICK_STATE", update)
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
      setError(e instanceof Error && !(e instanceof TypeError) ? e.message : "NETWORK");
    } finally {
      locked.current = false;
      setBusy(false);
    }
  }
  async function emit(input: object) {
    if (!socket.connected) throw new Error("OFFLINE");
    const ack = await socket
      .timeout(6000)
      .emitWithAck("COMMAND", { ...input, requestId: crypto.randomUUID() })
      .catch(() => {
        socket.disconnect().connect();
        throw new Error("TIMEOUT");
      });
    if (!ack.ok) throw new Error(ack.code ?? "INTERNAL");
  }
  async function queueCommand(input: QuickCommand) {
    if (!socket.connected) throw new Error("OFFLINE");
    const ack = await socket
      .timeout(6000)
      .emitWithAck("QUICK", input)
      .catch(() => {
        socket.disconnect().connect();
        throw new Error("TIMEOUT");
      });
    if (!ack.ok) throw new Error(ack.code ?? "INTERNAL");
  }
  async function enter(name: string, settings: Settings | string | null) {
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
              reject(new Error("CONNECT"));
            };
          const timer = setTimeout(failure, 6000);
          socket.once("connect", success).once("connect_error", failure).connect();
        });
      if (settings === null) {
        const ticket = crypto.randomUUID();
        sessionStorage.setItem(marker, ticket);
        setQuick({ status: "connecting" });
        try {
          await queueCommand({ type: "JOIN", ticket });
        } catch (e) {
          if (socket.connected) clearQuick();
          throw e;
        }
        return;
      }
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
  return {
    quick,
    offset: offset.current,
    home: () => {
      clearQuick();
      select(null);
    },
    queue: (input: QuickCommand) => task(() => queueCommand(input)),
    room,
    table,
    connected,
    busy,
    error,
    setError,
    enter,
    send,
    task,
  };
}
export type Client = ReturnType<typeof useGame>;
