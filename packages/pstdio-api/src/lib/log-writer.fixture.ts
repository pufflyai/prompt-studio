import { parentPort } from "node:worker_threads";
import { acquireFileMutationLock } from "pstdio-paths";

parentPort!.once("message", (path: string) => {
  acquireFileMutationLock(path);
  parentPort!.postMessage("locked");
  // Simulate preemption during an append, before the worker can release its claim.
  while (true) Math.sqrt(Math.random());
});
