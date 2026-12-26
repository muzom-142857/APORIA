import { Worker } from "node:worker_threads";
import type { PlayerView } from "@aporia/game-engine";
import { fallback, type Decision, type Options } from "./index.ts";

export function decideIsolated(
  view: PlayerView,
  options: Options,
  timeoutMs = ["EXCHANGE", "RULE_BUILD"].includes(view.public.phase) ? 3000 : 1000,
): Promise<Decision> {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1) throw new RangeError("BOT_TIMEOUT");
  const safe = { token: view.public.token, action: fallback(view) };
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./worker-entry.ts", import.meta.url), {
      workerData: { view, options },
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 64 },
    });
    const timer = setTimeout(() => {
      resolve(safe);
      void worker.terminate();
    }, timeoutMs);
    worker.once("message", (result: Decision) => {
      clearTimeout(timer);
      resolve(result);
    });
    worker.once("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    worker.once("exit", () => {
      clearTimeout(timer);
      resolve(safe);
    });
  });
}
