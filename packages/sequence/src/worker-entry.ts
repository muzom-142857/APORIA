import { parentPort, workerData } from "node:worker_threads";
import { hypothesis, parseRule, preview, RuleError } from "./index.ts";
import type { Job, Reply } from "./worker.ts";

const job: Job = workerData;
let reply: Reply;
try {
  const result = job.mode === "GUESS" ? hypothesis(job.source)
    : preview(parseRule(job.source), job.hand, job.policy, job.skips);
  reply = { ok: true, result };
} catch (error) {
  reply = error instanceof RuleError
    ? { ok: false, code: error.code, position: error.position }
    : { ok: false, code: "WORKER_ERROR", position: 0 };
}
parentPort?.postMessage(reply);
