import { createHash } from "node:crypto";
import { importAssetChunk } from "pst-storage";
import type { StorageLogEntry } from "pst-sync-contracts";
import { z } from "zod";
import { type HistoryTranscript, transcriptChunkBytes } from "../core-records/history/transcript";
import { createLineReader } from "../personal-history/log-entries";
import { createSessionLogFiles, historyNamespace } from "../personal-history/log-files";
import { sessionLogPublicationSchema } from "../personal-history/log-publication";
import { recordAssetByteOwner } from "../record-storage/asset-identity";
import type { HistoryPlan, HistoryRow } from "./private-history";
import { legacyTranscriptPages } from "./transcript-pages";

const headSchema = z.object({
  sequence: z.number().int().safe().nonnegative(),
  format: z.literal("append-log-v1").optional(),
});
export const sessionHead = (row: HistoryRow) => {
  const head = row.head === null ? null : headSchema.parse(row.head);
  const publication = row.publication === null ? null : sessionLogPublicationSchema.parse(row.publication);
  const sequence = head?.sequence ?? 0;
  if (publication && (publication.head > sequence || (publication.head > 0 && publication.format !== head?.format)))
    throw new Error("Unresolved private session publication");
  if (Number(row.streamHead) !== (head?.format ? sequence : 0)) throw new Error("Incomplete received session log");
  return sequence;
};
const linesSchema = z.object({ lines: z.array(z.string()).min(1) });

async function* pages(plan: HistoryPlan, row: HistoryRow, head: number) {
  if (!Number(row.streamHead)) {
    yield* legacyTranscriptPages(plan, row, head);
    return;
  }
  const payloads = createSessionLogFiles(plan.storageRoot).payloads(historyNamespace(plan), row.id);
  const decode = (bytes: Uint8Array) => payloads.decode<StorageLogEntry>(bytes);
  const address = { ownerId: plan.owner.id, session: row.id, device: row.deviceId, head };
  for await (const { value, pointer } of plan.source.receivedLog(address, decode)) {
    yield {
      lines: linesSchema.parse(value).lines,
      load: async () => linesSchema.parse((await decode(pointer)).value).lines,
    };
  }
}

// Index only positions and payload pointers. A late correction can replace an
// early message, so replay in message order after verifying the complete stream.
async function* messages(plan: HistoryPlan, row: HistoryRow, head: number) {
  type Load = () => Promise<string[]>;
  const positions = new Map<string, { index: number; load: Load; line: number }>();
  const read = createLineReader();
  for await (const { lines, load } of pages(plan, row, head)) {
    for (const [line, text] of lines.entries()) {
      const entry = read(text);
      if (!entry) throw new Error("Invalid received session message");
      positions.set(entry.message.id, { index: entry.index, load, line });
    }
  }
  let current: Load | undefined;
  let lines: string[] = [];
  let expected = 0;
  for (const position of [...positions.values()].sort((a, b) => a.index - b.index)) {
    if (position.index !== expected++) throw new Error("Incomplete received session messages");
    if (current !== position.load) {
      current = position.load;
      lines = await current();
    }
    yield (JSON.parse(lines[position.line]!) as { m: string }).m;
  }
}

async function* transcriptParts(plan: HistoryPlan, row: HistoryRow, head: number) {
  yield "[";
  let first = true;
  for await (const message of messages(plan, row, head)) {
    if (!first) yield ",";
    first = false;
    yield message;
  }
  yield "]";
}

export const receivedTranscript = async (
  plan: HistoryPlan,
  row: HistoryRow,
  head: number,
  pinned?: HistoryTranscript,
) => {
  // The writer's file was hashed and pinned in place. Reuse matching
  // ranges, even if an offline edit changed other parts of the transcript.
  const ranges = new Set(pinned?.chunks.map(({ $asset }) => $asset.sha256));
  const owner = recordAssetByteOwner({
    projectId: plan.projectId,
    ownerId: "core",
    space: { type: "private", userId: plan.userId },
  });
  const chunks: HistoryTranscript["chunks"] = [];
  const hash = createHash("sha256");
  const buffer = Buffer.alloc(transcriptChunkBytes);
  let offset = 0;
  let byteLength = 0;
  const flush = async () => {
    const data = buffer.subarray(0, offset);
    hash.update(data);
    const sha256 = createHash("sha256").update(data).digest("hex");
    const asset = { sha256, byteLength: offset, mediaType: "application/json" };
    if (!ranges.has(sha256)) await importAssetChunk(plan.storageRoot, owner, asset, data);
    chunks.push({ $asset: asset });
    byteLength += offset;
    offset = 0;
  };
  const append = async (text: string) => {
    const data = Buffer.from(text);
    let start = 0;
    while (start < data.length) {
      const length = Math.min(data.length - start, buffer.length - offset);
      data.copy(buffer, offset, start, start + length);
      offset += length;
      start += length;
      if (offset === buffer.length) await flush();
    }
  };
  for await (const part of transcriptParts(plan, row, head)) await append(part);
  if (offset) await flush();
  return { sha256: hash.digest("hex"), byteLength, chunks };
};
