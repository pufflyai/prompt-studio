import { serializeDatabaseError } from "../database-worker/protocol";
import { openWorkerFile, type PrepareHome } from "./open";
import { createWorkerExecutor } from "./read-summaries";
import type { Request } from "./requests";

declare const self: Worker;

export type Command = { type: "open"; path: string; storageRoot?: string } | { type: "close" } | Request;
export type Reply =
  | { type: "locked" }
  | { type: "phase"; phase: import("../client").DbOpenPhase }
  | { type: "success"; result: unknown }
  | { type: "failure"; error: ReturnType<typeof serializeDatabaseError> };

export function serveDatabaseWorker(prepare?: PrepareHome) {
  const send = (reply: Reply) => self.postMessage(reply);
  let file: (Awaited<ReturnType<typeof openWorkerFile>> & { run: ReturnType<typeof createWorkerExecutor> }) | undefined;
  async function run(command: Command) {
    if (command.type === "open") {
      const opened = await openWorkerFile(
        {
          path: command.path,
          storageRoot: command.storageRoot,
          onPhase: (phase) => send({ type: "phase", phase }),
          onLocked: () => send({ type: "locked" }),
        },
        prepare,
      );
      try {
        file = { ...opened, run: createWorkerExecutor(opened.sqlite) };
      } catch (error) {
        opened.dispose();
        throw error;
      }
      return;
    }
    if (!file) throw Error("SQLite database is closed");
    if (command.type === "close") {
      file.dispose();
      file = undefined;
      return;
    }
    return file.run(command);
  }
  self.onmessage = async ({ data }: MessageEvent<Command>) => {
    try {
      send({ type: "success", result: await run(data) });
    } catch (error) {
      send({ type: "failure", error: serializeDatabaseError(error) });
    }
  };
}
