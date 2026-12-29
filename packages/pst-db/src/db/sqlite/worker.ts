import { serializeDatabaseError } from "../database-worker/protocol";
import { openFile } from "./open";
import { createWorkerExecutor } from "./read-summaries";
import type { Request } from "./requests";

declare const self: Worker;

export type Command = { type: "open"; path: string } | { type: "close" } | Request;
export type Reply =
  | { type: "locked" }
  | { type: "success"; result: unknown }
  | { type: "failure"; error: ReturnType<typeof serializeDatabaseError> };

const send = (reply: Reply) => self.postMessage(reply);
let file: (ReturnType<typeof openFile> & { run: ReturnType<typeof createWorkerExecutor> }) | undefined;
async function run(command: Command) {
  if (command.type === "open") {
    const opened = openFile({ path: command.path, onLocked: () => send({ type: "locked" }) });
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
