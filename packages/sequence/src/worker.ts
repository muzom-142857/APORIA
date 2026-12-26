import { Worker } from "node:worker_threads";
import { RuleError, type defaultPolicy, type preview } from "./index.ts";

export type Job =
  | { mode: "GUESS"; source: string }
  | { mode: "REGISTER"; source: string; hand: number[]; policy?: typeof defaultPolicy; skips?: number };
export type Reply =
  | { ok: true; result: string[] | ReturnType<typeof preview> }
  | { ok: false; code: string; position: number };

/** Node adapter for bounded private previews and hypothesis checks. */
export function runIsolated(job: Job, timeoutMs = 250): Promise<string[] | ReturnType<typeof preview>> {
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0) throw new RangeError("TIME_LIMIT");
  if (typeof job.source !== "string" || Buffer.byteLength(job.source) > 4096)
    throw new RuleError("SOURCE_LIMIT", 0);
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./worker-entry.ts", import.meta.url), {
      workerData: job,
      execArgv: [],
      resourceLimits: { maxOldGenerationSizeMb: 32 }
    });
    const timer = setTimeout(() => {
      reject(new RuleError("TIME_LIMIT", 0));
      void worker.terminate();
    }, timeoutMs);
    worker.once("message", (reply: Reply) => {
      clearTimeout(timer);
      if (reply.ok) resolve(reply.result);
      else reject(new RuleError(reply.code, reply.position));
    });
    worker.once("error", () => { clearTimeout(timer); reject(new RuleError("WORKER_ERROR", 0)); });
    worker.once("exit", () => { clearTimeout(timer); reject(new RuleError("WORKER_EXIT", 0)); });
  });
}
