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

class CheckpointReader {
  state: CheckpointCursor;
  values: unknown[] = [];
  captured: number[] = [];
  valueStart: number;
  omittedValues = 0;
  complete = false;
  processed = 0;
  constructor(private input: ReadCheckpointPage) {
    this.state = { ...(input.cursor ?? initialCursor()) };
    this.valueStart = this.state.offset;
  }
  beginValue(byte: number) {
    const state = this.state;
    if (!state.started) {
      if (byte <= 32) return false;
      if (byte !== 91) throw new Error("Checkpoint must be a JSON array.");
      state.started = true;
      return false;
    }
    if (state.depth) return true;
    if (byte <= 32 || byte === 44) return false;
    if (byte === 93) {
      this.complete = true;
      return false;
    }
    if (byte !== 123) throw new Error("Checkpoint messages must be JSON objects.");
    this.valueStart = state.offset - 1;
    this.captured = [];
    state.skipping = false;
    return true;
  }
  advanceStructure(byte: number) {
    const state = this.state;
    if (state.string) {
      if (state.escaped) state.escaped = false;
      else if (byte === 92) state.escaped = true;
      else if (byte === 34) state.string = false;
      return;
    }
    if (byte === 34) state.string = true;
    else if (byte === 123 || byte === 91) state.depth++;
    else if (byte === 125 || byte === 93) state.depth--;
  }
  capture(byte: number) {
    if (this.state.skipping) return;
    if (this.captured.length === this.input.maxValueBytes) {
      this.state.skipping = true;
      this.captured = [];
    } else this.captured.push(byte);
  }
  consume(byte: number) {
    this.state.offset++;
    if (!this.beginValue(byte)) return;
    this.capture(byte);
    this.advanceStructure(byte);
    if (this.state.depth) return;
    this.processed++;
    if (this.state.skipping) this.omittedValues++;
    else this.values.push(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(this.captured))));
    this.captured = [];
    this.state.skipping = false;
  }
  result(scannedBytes: number) {
    // Small values crossing the remaining page budget are reread from their boundary.
    // Large values continue with parser metadata only; cursors never contain source text.
    if (this.state.depth && !this.state.skipping) {
      this.state.offset = this.valueStart;
      this.state.depth = 0;
      this.state.string = false;
      this.state.escaped = false;
    }
    return {
      values: this.values,
      cursor: this.complete ? null : this.state,
      scannedBytes,
      omittedValues: this.omittedValues,
    };
  }
}
function validateBounds(input: ReadCheckpointPage) {
  const valid = (value: number, maximum: number) => Number.isInteger(value) && value >= 1 && value <= maximum;
  if (
    !valid(input.limit, 200) ||
    !valid(input.maxScanBytes, 1024 * 1024) ||
    !valid(input.maxValueBytes, input.maxScanBytes)
  ) {
    throw new Error("Invalid checkpoint read bounds.");
  }
}

/** Read bounded complete values from the host-owned JSON array, without materializing its history. */
export async function readCheckpointPage(path: string, input: ReadCheckpointPage) {
  validateBounds(input);
  const reader = new CheckpointReader(input);
  let scannedBytes = 0;
  input.signal?.throwIfAborted();
  const file = await open(path, "r");
  try {
    while (scannedBytes < input.maxScanBytes && reader.processed < input.limit && !reader.complete) {
      input.signal?.throwIfAborted();
      const buffer = Buffer.alloc(Math.min(8192, input.maxScanBytes - scannedBytes));
      const { bytesRead } = await file.read(buffer, 0, buffer.length, reader.state.offset);
      scannedBytes += bytesRead;
      if (!bytesRead) throw new Error("Checkpoint JSON is incomplete.");
      for (let index = 0; index < bytesRead; index++) {
        reader.consume(buffer[index]!);
        if (reader.complete || reader.processed === input.limit) break;
      }
    }
    return reader.result(scannedBytes);
  } finally {
    await file.close();
  }
}
