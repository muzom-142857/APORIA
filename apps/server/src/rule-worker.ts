import { parentPort, workerData } from "node:worker_threads";
import { reduce, DomainError } from "@aporia/game-engine";
import { RuleError } from "@aporia/sequence";
try {
  parentPort?.postMessage({
    value: reduce(workerData.match, workerData.command, workerData.now).state,
  });
} catch (error) {
  parentPort?.postMessage({
    error:
      error instanceof DomainError
        ? error.code
        : error instanceof RuleError
          ? error.code
          : "INVALID_RULE",
  });
}
