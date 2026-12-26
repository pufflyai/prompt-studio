import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setImmediate } from "node:timers/promises";
import { createGunzip } from "node:zlib";
import { gen, none } from "stream-chain/core";
import fixUtf8Stream from "stream-chain/utils/fixUtf8Stream.js";
import { jsonParser, type Token } from "stream-json/core/parser.js";
import stringer from "stream-json/core/stringer.js";
import type { AssetUse } from "../asset-types";
import { decodeBudget, RecordsDecodeBudgetError } from "./budget";
import { InvalidRecordsPayloadError, validatePayload } from "./errors";
import { Metadata } from "./metadata";
import { type FrameKind, RootGate } from "./root";

const sliceBytes = 16 * 1024;
const nextToken = async (iterator: AsyncIterator<Token>) => {
  try {
    return await iterator.next();
  } catch (error) {
    // The maintained tokenizer is pure: no abort, provider, filesystem or store work occurs here.
    throw new InvalidRecordsPayloadError(error);
  }
};
const drain = async (streams: Readable[]) => {
  const closed = streams.map((stream) =>
    stream.closed ? Promise.resolve() : new Promise<void>((resolve) => stream.once("close", resolve)),
  );
  for (const stream of streams) stream.destroy();
  await Promise.all(closed);
};
const gzipFailure = (error: unknown) => {
  const code = (error as NodeJS.ErrnoException)?.code;
  return code === "Z_DATA_ERROR" || code === "Z_BUF_ERROR";
};

const readPass = async (
  bytes: Uint8Array,
  kind: FrameKind,
  metadata: Metadata,
  signal: AbortSignal,
  maxBytes: number,
  core?: string[],
) => {
  signal.throwIfAborted();
  const source = Readable.from(
    (async function* () {
      for (let offset = 0; offset < bytes.length; offset += sliceBytes) {
        signal.throwIfAborted();
        yield bytes.subarray(offset, offset + sliceBytes);
      }
    })(),
    { objectMode: false, highWaterMark: sliceBytes },
  );
  const gunzip = createGunzip({ chunkSize: sliceBytes });
  // This is the library's parser composition. Its raw-tokenizer types correctly model gen's pull API.
  const parse = gen(
    fixUtf8Stream({ ignoreBOM: true }),
    jsonParser({
      packValues: false,
      streamValues: true,
      maxDepth: Infinity,
      maxPackedLength: Infinity,
    }),
  );
  let inflated = 0;
  let retained = 0;
  const fragments: string[] = [];
  const stringify = core ? stringer() : undefined;
  const gate = new RootGate(
    metadata,
    (token) => {
      if (!stringify) return;
      // Match the writer's escaping. The library otherwise expands DEL and C1 characters.
      const text = token.name === "stringChunk" ? JSON.stringify(token.value).slice(1, -1) : stringify(token);
      if (typeof text === "string") fragments.push(text);
    },
    kind,
  );
  const consume = async (piece: Uint8Array | typeof none) => {
    const tokens = parse(piece);
    try {
      for (;;) {
        const next = await nextToken(tokens);
        if (next.done) break;
        signal.throwIfAborted();
        validatePayload(() => gate.step(next.value));
      }
    } finally {
      await tokens.return(undefined);
    }
    // Keep at most one string per slice across the pass, even for many tiny tokens.
    if (core && fragments.length) {
      const text = fragments.join("");
      fragments.length = 0;
      retained += Buffer.byteLength(text);
      if (retained > maxBytes) throw new RecordsDecodeBudgetError(maxBytes);
      core.push(text);
    }
  };
  let failed = false;
  let failure: unknown;
  try {
    await pipeline(
      source,
      gunzip,
      async (chunks: AsyncIterable<Uint8Array>) => {
        for await (const chunk of chunks) {
          inflated += chunk.byteLength;
          if (inflated > maxBytes) throw new RecordsDecodeBudgetError(maxBytes);
          for (let offset = 0; offset < chunk.length; offset += sliceBytes) {
            signal.throwIfAborted();
            await consume(chunk.subarray(offset, offset + sliceBytes));
            // A real macrotask boundary admits external abort/status callbacks even with buffered input.
            await setImmediate(undefined, { signal });
          }
        }
        await consume(none);
        signal.throwIfAborted();
        validatePayload(() => gate.finish());
      },
      { signal },
    );
  } catch (error) {
    failed = true;
    failure = error;
  } finally {
    await drain([source, gunzip]);
  }
  signal.throwIfAborted();
  if (failed) {
    if (gzipFailure(failure)) throw new InvalidRecordsPayloadError(failure);
    throw failure;
  }
};

/** Input is privately owned decrypted gzip bytes, immutable until this decode/replay has settled. */
export const decodeOwnedCore = async (
  bytes: Uint8Array,
  kind: FrameKind,
  signal: AbortSignal,
  maxBytes = decodeBudget("frame"),
) => {
  const parts: string[] = [];
  const skipped = new Metadata(false);
  await readPass(bytes, kind, skipped, signal, maxBytes, parts);
  signal.throwIfAborted();
  const text = parts.join("");
  parts.length = 0;
  const value = validatePayload(() => JSON.parse(text) as unknown);
  signal.throwIfAborted();
  return {
    value,
    hasAssets: skipped.started,
    async assets(uses: AssetUse[]) {
      signal.throwIfAborted();
      if (skipped.count !== uses.length)
        throw new InvalidRecordsPayloadError(
          new Error(skipped.count < uses.length ? "Missing asset descriptor" : "Extra asset descriptor"),
        );
      // The first pass has validated the complete empty/absent metadata shape already.
      if (!uses.length) return [];
      const captured = new Metadata(true, uses);
      await readPass(bytes, kind, captured, signal, maxBytes);
      signal.throwIfAborted();
      return captured.values;
    },
  };
};
