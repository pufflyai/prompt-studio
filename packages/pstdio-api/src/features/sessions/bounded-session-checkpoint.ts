import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { type SessionMessage, sessionMessageSchema } from "pstdio-api-contracts";
import type { SessionsRouteDeps } from "./deps";

export const checkpointScanLimit = 4 * 1024 * 1024;
export const checkpointMessageLimit = 256 * 1024;

type Phase = "start" | "first" | "separator" | "next" | "object" | "done";
class MessageArrayReader {
  phase: Phase = "start";
  body = "";
  size = 0;
  depth = 0;
  quoted = false;
  escaped = false;
  constructor(private maximum: number) {}
  begin() {
    this.phase = "object";
    this.body = "{";
    this.size = 1;
    this.depth = 1;
    this.quoted = false;
    this.escaped = false;
  }
  stringCharacter(char: string) {
    if (this.escaped) {
      this.escaped = false;
      return;
    }
    if (char === "\\") {
      this.escaped = true;
      return;
    }
    if (char === '"') this.quoted = false;
  }
  objectCharacter(char: string) {
    this.body += char;
    this.size += Buffer.byteLength(char);
    if (this.size > this.maximum) throw new Error("restricted_source_limit");
    if (this.quoted) {
      this.stringCharacter(char);
      return;
    }
    if (char === '"') this.quoted = true;
    else if (char === "{" || char === "[") this.depth++;
    else if (char === "}" || char === "]") this.depth--;
    if (this.depth !== 0) return;
    let message: SessionMessage;
    try {
      message = sessionMessageSchema.parse(JSON.parse(this.body));
    } catch {
      throw new Error("restricted_checkpoint_invalid");
    }
    this.body = "";
    this.phase = "separator";
    return message;
  }
  outsideCharacter(char: string) {
    if (/\s/u.test(char)) return;
    switch (this.phase) {
      case "start":
        if (char === "[") {
          this.phase = "first";
          return;
        }
        break;
      case "first":
        if (char === "]") {
          this.phase = "done";
          return;
        }
        if (char === "{") {
          this.begin();
          return;
        }
        break;
      case "separator":
        if (char === "]") {
          this.phase = "done";
          return;
        }
        if (char === ",") {
          this.phase = "next";
          return;
        }
        break;
      case "next":
        if (char === "{") {
          this.begin();
          return;
        }
        break;
    }
    throw new Error("restricted_checkpoint_invalid");
  }
  read(char: string) {
    if (this.phase === "object") return this.objectCharacter(char);
    this.outsideCharacter(char);
    return undefined;
  }
}

/** Parse one array item at a time. Neither a large history nor one large tool
 * payload may turn a bounded request read into a whole-transcript allocation. */
export async function* parseBoundedMessageArray(
  chunks: AsyncIterable<string>,
  limits = { scan: checkpointScanLimit, message: checkpointMessageLimit },
) {
  const reader = new MessageArrayReader(limits.message);
  let total = 0;
  for await (const chunk of chunks) {
    total += Buffer.byteLength(chunk);
    if (total > limits.scan) throw new Error("restricted_source_limit");
    for (const char of chunk) {
      const message = reader.read(char);
      if (message) yield message;
    }
  }
  if (reader.phase !== "done") throw new Error("restricted_checkpoint_invalid");
}

export async function* boundedCheckpointMessages(
  deps: Pick<SessionsRouteDeps, "sessionService" | "fileService">,
  sessionId: string,
) {
  const session = await deps.sessionService.get(sessionId);
  const file = session?.session_file_id ? await deps.fileService.get(session.session_file_id) : null;
  if (!file || file.project_id !== session?.project_id || file.file_kind !== "session_messages")
    throw new Error("restricted_source_unavailable");
  if (file.size_bytes > checkpointScanLimit) throw new Error("restricted_source_limit");
  const hash = createHash("sha256");
  let size = 0;
  async function* textChunks() {
    const decoder = new TextDecoder("utf-8", { fatal: true });
    for await (const chunk of createReadStream(file!.storage_path, { highWaterMark: 64 * 1024 })) {
      const bytes = chunk as Buffer;
      size += bytes.byteLength;
      if (size > checkpointScanLimit) throw new Error("restricted_source_limit");
      hash.update(bytes);
      yield decoder.decode(bytes, { stream: true });
    }
    yield decoder.decode();
  }
  try {
    yield* parseBoundedMessageArray(textChunks());
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("restricted_")) throw error;
    throw new Error("restricted_source_unavailable");
  }
  const [current, latest] = await Promise.all([deps.fileService.get(file.id), deps.sessionService.get(sessionId)]);
  if (
    size !== file.size_bytes ||
    hash.digest("hex") !== file.hash ||
    current?.hash !== file.hash ||
    current?.updated_at !== file.updated_at ||
    latest?.session_file_id !== file.id
  )
    throw new Error("restricted_source_changed");
}
