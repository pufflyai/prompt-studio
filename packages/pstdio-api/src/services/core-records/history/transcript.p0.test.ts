import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AssetReference, ExtensionAssetsApi } from "pstdio-api-contracts/extension-kernel";
import { readTranscript, stageTranscript, transcriptChunkBytes } from "./transcript";

const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
const fixture = async () => {
  const root = await mkdtemp(join(tmpdir(), "history-transcript-"));
  const stages = new Map<string, AssetReference>();
  const cancelled: string[] = [];
  const assets: ExtensionAssetsApi = {
    async stage({ operationId, source }) {
      const bytes = new Uint8Array(await source.arrayBuffer());
      const asset = { sha256: digest(bytes), byteLength: bytes.length, mediaType: source.type };
      await writeFile(join(root, asset.sha256), bytes);
      stages.set(operationId, asset);
      return asset;
    },
    async read(asset) {
      return new Blob([await readFile(join(root, asset.sha256))]).stream();
    },
    async verifyComplete(refs) {
      for (const asset of refs) expect(digest(await readFile(join(root, asset.sha256)))).toBe(asset.sha256);
    },
    getTransfer: async () => undefined,
    async cancel(id) {
      cancelled.push(id);
      return undefined;
    },
  };
  const path = join(root, "source.json");
  return { root, path, stages, cancelled, assets, close: () => rm(root, { recursive: true, force: true }) };
};

test("a captured transcript publishes immutable chunks no larger than one MiB and reads them in order", async () => {
  const files = await fixture();
  try {
    const bytes = Buffer.alloc(transcriptChunkBytes * 2 + 17, 7);
    await writeFile(files.path, bytes);
    const staged = await stageTranscript({
      file: { path: files.path, byteLength: bytes.length, sha256: digest(bytes), mediaType: "application/json" },
      assets: files.assets,
      operationId: "snapshot",
    });
    expect(staged.value.chunks.map((chunk) => chunk.$asset.byteLength)).toEqual([
      transcriptChunkBytes,
      transcriptChunkBytes,
      17,
    ]);
    await writeFile(files.path, "a newer source snapshot");
    const received = await new Response(readTranscript(staged.value, files.assets)).arrayBuffer();
    expect(Buffer.from(received)).toEqual(bytes);
    expect(staged.value.sha256).toBe(digest(bytes));
    expect(files.cancelled).toEqual([]);
  } finally {
    await files.close();
  }
});

test("changed captured bytes cancel staged identities and cannot publish a mismatched transcript", async () => {
  const files = await fixture();
  try {
    await writeFile(files.path, "later");
    await expect(
      stageTranscript({
        file: { path: files.path, byteLength: 5, sha256: digest(Buffer.from("older")) },
        assets: files.assets,
        operationId: "same-revision",
      }),
    ).rejects.toThrow("snapshot changed");
    expect(files.cancelled.length).toBeGreaterThan(0);
  } finally {
    await files.close();
  }
});

test("cancellation between transcript chunks stops staging and cancels admitted operations", async () => {
  const files = await fixture();
  const controller = new AbortController();
  try {
    const bytes = Buffer.alloc(transcriptChunkBytes + 1, 3);
    await writeFile(files.path, bytes);
    const stage = files.assets.stage;
    files.assets.stage = async (input) => {
      const asset = await stage(input);
      controller.abort(new Error("history closed"));
      return asset;
    };
    await expect(
      stageTranscript({
        file: { path: files.path, byteLength: bytes.length, sha256: digest(bytes) },
        assets: files.assets,
        operationId: "cancelled",
        signal: controller.signal,
      }),
    ).rejects.toThrow("history closed");
    expect(files.stages.size).toBe(1);
    expect(files.cancelled).toHaveLength(1);
  } finally {
    await files.close();
  }
});

test("an incomplete or changed immutable transcript is rejected at stream completion", async () => {
  const files = await fixture();
  try {
    const bytes = Buffer.from("captured transcript");
    await writeFile(files.path, bytes);
    const staged = await stageTranscript({
      file: { path: files.path, byteLength: bytes.length, sha256: digest(bytes) },
      assets: files.assets,
      operationId: "read-integrity",
    });
    const asset = staged.value.chunks[0].$asset;
    await writeFile(join(files.root, asset.sha256), Buffer.alloc(bytes.length, 1));
    await expect(new Response(readTranscript(staged.value, files.assets)).arrayBuffer()).rejects.toThrow(
      "hash mismatch",
    );
    await writeFile(join(files.root, asset.sha256), bytes.subarray(0, -1));
    await expect(new Response(readTranscript(staged.value, files.assets)).arrayBuffer()).rejects.toThrow("Incomplete");
  } finally {
    await files.close();
  }
});

test("closing a history read cancels the active asset reader even while its next bytes are pending", async () => {
  const files = await fixture();
  const controller = new AbortController();
  let cancelled = 0;
  let opened!: () => void;
  const reading = new Promise<void>((resolve) => {
    opened = resolve;
  });
  try {
    const bytes = Buffer.from("pending transcript");
    const asset = { sha256: digest(bytes), byteLength: bytes.length, mediaType: "application/json" };
    files.assets.read = async () =>
      new ReadableStream<Uint8Array>({
        pull() {
          opened();
          return new Promise<void>(() => {});
        },
        cancel() {
          cancelled++;
        },
      });
    const stream = readTranscript(
      { sha256: asset.sha256, byteLength: bytes.length, chunks: [{ $asset: asset }] },
      files.assets,
      controller.signal,
    );
    const read = stream.getReader().read();
    await reading;
    controller.abort(new Error("history read closed"));
    await expect(read).rejects.toThrow("history read closed");
    expect(cancelled).toBe(1);
  } finally {
    await files.close();
  }
});
