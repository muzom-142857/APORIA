import type { Difficulty } from "@aporia/bot";
import type { Match } from "@aporia/game-engine";
import type { Settings, Ack, LobbyState } from "@aporia/protocol";
export interface Guest {
  id: string;
  name: string;
  expires: number;
}
export interface Seat {
  session: string | null;
  name: string;
  difficulty: Difficulty | null;
  ready: boolean;
  disconnectAt: number | null;
}
export interface Room {
  quickTickets?: string[];
  quick?: "human" | "ai";
  id: string;
  code: string;
  owner: string | null;
  revision: number;
  settings: Settings;
  seats: (Seat | null)[];
  matchId: string | null;
}
export interface Active {
  room: Room;
  match: Match | null;
}
export interface Receipt {
  scope: string;
  session: string;
  request: string;
  digest: string;
  ack: Ack;
}
export class Fault extends Error {
  readonly status: number;
  constructor(code: string, status = 400) {
    super(code);
    this.status = status;
  }
}
export function need(condition: unknown, code = "ILLEGAL_ACTION", status = 400): asserts condition {
  if (!condition) throw new Fault(code, status);
}
export function seatOf(r: Room, session: string) {
  return r.seats.findIndex((s) => s?.session === session);
}
export function lobbyView(r: Room, session: string): LobbyState {
  return {
    roomId: r.id,
    quick: r.quick,
    quickTicket: r.quickTickets?.[seatOf(r, session)],
    joinCode: r.code,
    revision: r.revision,
    matchId: r.matchId,
    version: r.settings.version,
    maxPlayers: r.settings.maxPlayers,
    timers: r.settings.timers,
    selfSeat: seatOf(r, session),
    ownerSeat: r.owner ? seatOf(r, r.owner) : null,
    seats: r.seats.map(
      (s) =>
        s && {
          name: s.name,
          kind: s.difficulty ? "bot" : "human",
          difficulty: s.difficulty,
          ready: s.ready,
        },
    ),
  };
}
