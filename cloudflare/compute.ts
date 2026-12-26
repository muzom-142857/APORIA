import { decide, type Options } from "../packages/bot/src/index.ts";
import { parseRule, preview } from "../packages/sequence/src/index.ts";
import type { PlayerView } from "../packages/game-engine/src/index.ts";
import type { Job } from "../packages/sequence/src/worker.ts";

export async function decideIsolated(view: PlayerView, options: Options) {
  return decide(view, { ...options, budget: 240 });
}
export async function runIsolated(job: Extract<Job, { mode: "REGISTER" }>) {
  return preview(parseRule(job.source), job.hand, job.policy, job.skips);
}
