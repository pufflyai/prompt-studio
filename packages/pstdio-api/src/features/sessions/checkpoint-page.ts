import { open } from "node:fs/promises";

/** Internal cursor state. Public callers must receive an authenticated opaque cursor instead. */
export interface CheckpointCursor {
  offset: number;
  started: boolean;
  depth: number;
  string: boolean;
  escaped: boolean;
  skipping: boolean;
}
interface ReadCheckpointPage {
  cursor?: CheckpointCursor;
  limit: number;
  maxScanBytes: number;
  maxValueBytes: number;
  signal?: AbortSignal;
}
const initialCursor = (): CheckpointCursor => ({
  offset: 0,
  started: false,
  depth: 0,
  string: false,
  escaped: false,
  skipping: false,
});

/** Read bounded complete values from the host-owned JSON array, without materializing its history. */
export async function readCheckpointPage(path: string, input: ReadCheckpointPage) {
  if (
    !Number.isInteger(input.limit) ||
    input.limit < 1 ||
    input.limit > 200 ||
    !Number.isInteger(input.maxScanBytes) ||
    input.maxScanBytes < 1 ||
    input.maxScanBytes > 1024 * 1024 ||
    !Number.isInteger(input.maxValueBytes) ||
    input.maxValueBytes < 1 ||
    input.maxValueBytes > input.maxScanBytes
  ) {
    throw new Error("Invalid checkpoint read bounds.");
  }
  const state = { ...(input.cursor ?? initialCursor()) };
  const values: unknown[] = [];
  let captured: number[] = [];
  let valueStart = state.offset;
  let scannedBytes = 0;
  let omittedValues = 0;
  let complete = false;
  let processed = 0;
  input.signal?.throwIfAborted();
  const file = await open(path, "r");
  try {
    while (scannedBytes < input.maxScanBytes && processed < input.limit && !complete) {
      input.signal?.throwIfAborted();
      const buffer = Buffer.alloc(Math.min(8192, input.maxScanBytes - scannedBytes));
      const { bytesRead } = await file.read(buffer, 0, buffer.length, state.offset);
      scannedBytes += bytesRead;
      if (!bytesRead) throw new Error("Checkpoint JSON is incomplete.");
      for (let index = 0; index < bytesRead; index++) {
        const byte = buffer[index]!;
        state.offset++;
        if (!state.started) {
          if (byte <= 32) continue;
          if (byte !== 91) throw new Error("Checkpoint must be a JSON array.");
          state.started = true;
          continue;
        }
        if (!state.depth) {
          if (byte <= 32 || byte === 44) continue;
          if (byte === 93) {
            complete = true;
            break;
          }
          if (byte !== 123) throw new Error("Checkpoint messages must be JSON objects.");
          valueStart = state.offset - 1;
          captured = [];
          state.skipping = false;
        }
        if (!state.skipping) {
          if (captured.length === input.maxValueBytes) {
            state.skipping = true;
            captured = [];
          } else captured.push(byte);
        }
        if (state.string) {
          if (state.escaped) state.escaped = false;
          else if (byte === 92) state.escaped = true;
          else if (byte === 34) state.string = false;
        } else if (byte === 34) state.string = true;
        else if (byte === 123 || byte === 91) state.depth++;
        else if (byte === 125 || byte === 93) state.depth--;
        if (state.depth) continue;
        processed++;
        if (state.skipping) omittedValues++;
        else values.push(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(captured))));
        captured = [];
        state.skipping = false;
        if (processed === input.limit) break;
      }
    }
    // A small value crossing this page's remaining budget is reread from its boundary.
    // Large values continue with parser metadata only; no transcript text enters the cursor.
    if (state.depth && !state.skipping) {
      state.offset = valueStart;
      state.depth = 0;
      state.string = false;
      state.escaped = false;
    }
    return { values, cursor: complete ? null : state, scannedBytes, omittedValues };
  } finally {
    await file.close();
  }
}
