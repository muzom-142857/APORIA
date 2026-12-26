import { Worker } from "node:worker_threads";
import { reduce, type Match, type Command } from "@aporia/game-engine";
export { action } from "./action-input.ts";
import { Fault } from "./types.ts";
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
