import { parentPort, workerData } from "node:worker_threads";
import { decide } from "./index.ts";
parentPort?.postMessage(decide(workerData.view, workerData.options));
