import { Worker } from "node:worker_threads";
import { reduce, type Action, type Match, type Command } from "@aporia/game-engine";
import type { MatchInput } from "@aporia/protocol";
import { Fault } from "./types.ts";

export function action(input: Exclude<MatchInput, { type: "RESYNC" | "PREVIEW_RULE" }>): Action {
  switch (input.type) {
    case "EXCHANGE":
      return { type: input.type, ids: input.payload.cardIds };
    case "PLAY":
      return { type: input.type, id: input.payload.cardId };
    case "GUESS_RULE":
    case "SUBMIT_FINAL_GUESS":
      return { type: input.type, target: input.payload.targetId, source: input.payload.source };
    case "LOCK_RULE":
      return { type: input.type, source: input.payload.source };
    case "PREDICT":
      return { type: input.type, value: input.payload.value };
    default:
      return { type: input.type };
  }
}
export async function apply(m: Match, command: Command, now: number): Promise<Match> {
  if (!("source" in command.action)) return reduce(m, command, now).state;
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./rule-worker.ts", import.meta.url), {
      workerData: { match: m, command, now },
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 48 },
    });
    const timer = setTimeout(() => {
      reject(new Fault("TIME_LIMIT"));
      void worker.terminate();
    }, 250);
    worker.once("message", (r) => {
      clearTimeout(timer);
      if (r.error) reject(new Fault(r.error));
      else resolve(r.value);
    });
    worker.once("error", () => {
      clearTimeout(timer);
      reject(new Fault("WORKER_ERROR", 503));
    });
    worker.once("exit", () => {
      clearTimeout(timer);
      reject(new Fault("WORKER_EXIT", 503));
    });
  });
}
