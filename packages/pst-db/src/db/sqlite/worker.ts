import { serializeDatabaseError } from "../database-worker/protocol";
import { openFile } from "./open";
import { execute, type Request } from "./requests";

declare const self: Worker;

export type Command = { type: "open"; path: string } | { type: "close" } | Request;
export type Reply =
  | { type: "locked" }
  | { type: "success"; result: unknown }
  | { type: "failure"; error: ReturnType<typeof serializeDatabaseError> };

const send = (reply: Reply) => self.postMessage(reply);
let file: ReturnType<typeof openFile> | undefined;
async function run(command: Command) {
  if (command.type === "open") {
    file = openFile({ path: command.path, onLocked: () => send({ type: "locked" }) });
    return;
  }
  if (!file) throw Error("SQLite database is closed");
  if (command.type === "close") {
    file.dispose();
    file = undefined;
    return;
  }
  return execute(file.sqlite, command);
}
self.onmessage = async ({ data }: MessageEvent<Command>) => {
  try {
    send({ type: "success", result: await run(data) });
  } catch (error) {
    send({ type: "failure", error: serializeDatabaseError(error) });
  }
};
