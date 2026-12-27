import { z } from "zod";

export const id = z.string().uuid();
export const code = z.string().regex(/^[A-Z2-9]{8}$/);
export const difficulty = z.enum(["Easy", "Normal", "Hard"]);
export const name = z
  .string()
  .trim()
  .min(1)
  .max(24)
  .regex(/^[^\p{Cc}\p{Cf}]+$/u);
const integer = z.number().int().safe().nonnegative();
const slot = integer.max(3);
const source = z
  .string()
  .min(1)
  .max(4096)
  .refine((v) => new TextEncoder().encode(v).length <= 4096);
const empty = z.object({}).strict();
const duration = z.number().int().min(1000).max(600000);
export const roomSettings = z
  .object({
    version: z.enum(["0.1.0", "0.2.0", "0.3.0"]).optional(),
    maxPlayers: z.number().int().min(2).max(4),
    timers: z
      .object({
        EXCHANGE: duration,
        RULE_BUILD: duration,
        TURN_DECIDE: duration,
        PREDICT_WINDOW: duration,
        FINAL_DEDUCTION: duration,
      })
      .strict()
      .partial()
      .default({}),
    botConfig: z.array(difficulty).max(3).default([]),
  })
  .strict()
  .refine((v) => v.botConfig.length < v.maxPlayers);
export const sessionInput = z.object({ name }).strict();
const room = { roomId: id, requestId: id };
const match = { matchId: id, requestId: id, phaseToken: integer };
function lobby<T extends string, P extends z.ZodTypeAny>(type: T, payload: P) {
  return z.object({ ...room, type: z.literal(type), payload }).strict();
}
function game<T extends string, P extends z.ZodTypeAny>(type: T, payload: P) {
  return z.object({ ...match, type: z.literal(type), payload }).strict();
}
export const command = z.discriminatedUnion("type", [
  lobby("JOIN_ROOM", z.object({ joinCode: code }).strict()),
  lobby("LEAVE_ROOM", empty),
  lobby("SET_READY", z.object({ ready: z.boolean() }).strict()),
  lobby("SET_BOT", z.object({ seat: slot, difficulty: difficulty.nullable() }).strict()),
  lobby("MOVE_SEAT", z.object({ seat: slot }).strict()),
  lobby("TRANSFER_OWNER", z.object({ seat: slot }).strict()),
  lobby("START_MATCH", empty),
  lobby("RETURN_LOBBY", empty),
  game("RESYNC", z.object({ lastEventSeq: integer }).strict()),
  game("PREVIEW_RULE", z.object({ source }).strict()),
  game("LOCK_RULE", z.object({ source }).strict()),
  game("EXCHANGE", z.object({ cardIds: z.array(id).max(5) }).strict()),
  game("KEEP", z.object({ cardIds: z.array(id).max(10), starter: slot.optional() }).strict()),
  game("END_TURN", empty),
  game("FORFEIT_SET", empty),
  game("FINISH_EXCHANGE", empty),
  game("PLAY", z.object({ cardId: id }).strict()),
  game("SKIP", empty),
  game("END_SEQUENCE", empty),
  game("PREDICT", z.object({ value: integer.max(99) }).strict()),
  game("PASS_PREDICTION", empty),
  game("GUESS_RULE", z.object({ targetId: slot, source }).strict()),
  game("SUBMIT_FINAL_GUESS", z.object({ targetId: slot, source }).strict()),
  game("PASS_FINAL_GUESS", empty),
  game("RESIGN", empty),
]);
export type Input = z.infer<typeof command>;
export type LobbyInput = Extract<Input, { roomId: string }>;
export type MatchInput = Extract<Input, { matchId: string }>;
export type Settings = z.infer<typeof roomSettings>;
export type Ack = { requestId: string; revision: number; matchId?: string };

export interface LobbyState {
  quickTicket?: string;
  quick?: "human" | "ai";
  roomId: string;
  joinCode: string;
  revision: number;
  matchId: string | null;
  maxPlayers: number;
  version?: Settings["version"];
  timers: Settings["timers"];
  selfSeat: number;
  ownerSeat: number | null;
  seats: ({
    name: string;
    kind: "bot" | "human";
    difficulty: z.infer<typeof difficulty> | null;
    ready: boolean;
  } | null)[];
}

export const quickCommand = z.discriminatedUnion("type", [
  z.object({ type: z.literal("JOIN"), ticket: id }).strict(),
  z.object({ type: z.literal("SYNC") }).strict(),
  z.object({ type: z.literal("ACCEPT"), ticket: id, offer: id }).strict(),
  z.object({ type: z.literal("CANCEL"), ticket: id }).strict(),
  z.object({ type: z.literal("AI"), ticket: id }).strict(),
]);
export type QuickCommand = z.infer<typeof quickCommand>;
export type QuickState =
  | { status: "connecting"; ticket: string }
  | { status: "cancelled"; reason: "timeout" | "cancel" | "expired" | "failed" }
  | {
      status: "searching" | "found" | "accepting";
      ticket: string;
      joined: number;
      now: number;
      offer?: string;
      deadline?: number;
    };
