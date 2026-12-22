import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { recordStorageFixture } from "./storage.fixture";

const asset = (text: string) => ({
  sha256: createHash("sha256").update(text).digest("hex"),
  byteLength: Buffer.byteLength(text),
  mediaType: "text/plain",
});
const bytes = (text: string) => new Blob([text]).stream();

test("Records asset transfers resume durable prefixes after restart and share operation identity with public Blob staging", async () => {
  const state = await recordStorageFixture();
  try {
    const source = new Blob(["abcdef"], { type: "text/plain" });
    const expected = { ...asset("abcdef"), mediaType: source.type };
    let transfers = state.records.forAssetTransfers(state.owner);
    expect(await transfers.begin("upload", expected)).toMatchObject({ status: "staging", uploadedByteLength: 0 });
    expect(await transfers.append("upload", 0, bytes("abc"))).toMatchObject({
      status: "staging",
      uploadedByteLength: 3,
    });
    await state.reopen();
    transfers = state.records.forAssetTransfers(state.owner);
    expect(await transfers.get("upload")).toMatchObject({ status: "staging", uploadedByteLength: 3 });
    await expect(transfers.begin("upload", asset("changed"))).rejects.toMatchObject({
      code: "ASSET_OPERATION_CONFLICT",
    });
    await expect(transfers.append("upload", 0, bytes("abc"))).rejects.toMatchObject({ code: "ASSET_OFFSET_MISMATCH" });
    const reference = await state.records.forAssets(state.owner).stage({ operationId: "upload", source });
    expect(reference).toEqual(expected);
    expect(await transfers.complete("upload")).toEqual({ status: "complete", operationId: "upload", asset: expected });
    expect(await new Response(await transfers.read(reference)).text()).toBe("abcdef");
    expect(await transfers.begin("same-content", expected)).toMatchObject({ status: "complete", asset: expected });
    expect(
      await state.records.forAssetTransfers({ ...state.owner, ownerId: "other.files" }).get("upload"),
    ).toBeUndefined();
    expect(await state.records.forAssetTransfers({ ...state.owner, projectId: "q" }).get("upload")).toBeUndefined();
    expect(
      await state.records
        .forAssetTransfers({ ...state.owner, space: { type: "private", userId: "private-account" } })
        .get("upload"),
    ).toBeUndefined();
  } finally {
    await state.close();
  }
});

test("disconnected Records uploads retain their durable prefix while explicit cancellation interrupts the owner operation", async () => {
  const state = await recordStorageFixture();
  const request = new AbortController();
  const waiting = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  let stopped = false;
  let pulls = 0;
  const source = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        if (!pulls++) controller.enqueue(new TextEncoder().encode("first"));
        else {
          waiting.resolve();
          await released.promise;
        }
      },
      cancel() {
        stopped = true;
        released.resolve();
      },
    },
    { highWaterMark: 0 },
  );
  try {
    const transfers = state.records.forAssetTransfers(state.owner);
    await transfers.begin("resume", asset("firstsecond"));
    const upload = transfers.append("resume", 0, source, request.signal);
    await waiting.promise;
    request.abort();
    await expect(upload).rejects.toMatchObject({ name: "AbortError" });
    expect(stopped).toBe(true);
    expect(await transfers.get("resume")).toMatchObject({ status: "staging", uploadedByteLength: 5 });
    await transfers.append("resume", 5, bytes("second"));
    expect(await transfers.complete("resume")).toMatchObject({ status: "complete" });
    await transfers.begin("cancelled", asset("temporary"));
    await transfers.append("cancelled", 0, bytes("temp"));
    expect(await transfers.cancel("cancelled")).toMatchObject({ status: "cancelled" });
    await state.reopen();
    const reopened = state.records.forAssetTransfers(state.owner);
    expect(await reopened.begin("cancelled", asset("temporary"))).toMatchObject({ status: "cancelled" });
    await expect(reopened.append("cancelled", 0, bytes("temporary"))).rejects.toMatchObject({
      code: "ASSET_TRANSFER_CANCELLED",
    });
    expect(await new Response(await reopened.read(asset("firstsecond"))).text()).toBe("firstsecond");
  } finally {
    request.abort();
    released.resolve();
    await state.close();
  }
});

test("Records asset completion refuses incomplete and corrupt bytes and serializes duplicate offset writers", async () => {
  const state = await recordStorageFixture();
  try {
    const transfers = state.records.forAssetTransfers(state.owner);
    await transfers.begin("complete", asset("right"));
    await transfers.append("complete", 0, bytes("ri"));
    await expect(transfers.complete("complete")).rejects.toMatchObject({ code: "ASSET_INTEGRITY_MISMATCH" });
    expect(await transfers.get("complete")).toMatchObject({ status: "staging", uploadedByteLength: 2 });
    await expect(transfers.append("complete", 2, bytes("ght-extra"))).rejects.toMatchObject({
      code: "ASSET_INTEGRITY_MISMATCH",
    });
    const results = await Promise.allSettled([
      transfers.append("complete", 2, bytes("ght")),
      transfers.append("complete", 2, bytes("ght")),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.find((result) => result.status === "rejected")).toMatchObject({
      reason: { code: "ASSET_OFFSET_MISMATCH" },
    });
    expect(await transfers.complete("complete")).toMatchObject({ status: "complete", asset: asset("right") });
  } finally {
    await state.close();
  }
});

test("public cancellation interrupts active and queued host writes without reviving the transfer", async () => {
  const state = await recordStorageFixture();
  const waiting = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  let pulls = 0;
  let queuedCancelled = false;
  const source = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        if (!pulls++) controller.enqueue(new TextEncoder().encode("first"));
        else {
          waiting.resolve();
          await released.promise;
        }
      },
      cancel() {
        released.resolve();
      },
    },
    { highWaterMark: 0 },
  );
  try {
    const transfers = state.records.forAssetTransfers(state.owner);
    await transfers.begin("shared-cancel", asset("firstsecond"));
    const active = transfers.append("shared-cancel", 0, source).catch((error: unknown) => error);
    await waiting.promise;
    const queued = transfers
      .append(
        "shared-cancel",
        5,
        new ReadableStream<Uint8Array>({
          cancel() {
            queuedCancelled = true;
          },
        }),
      )
      .catch((error: unknown) => error);
    expect(await state.records.forAssets(state.owner).cancel("shared-cancel")).toMatchObject({ status: "cancelled" });
    expect(await active).toMatchObject({ code: "ASSET_TRANSFER_CANCELLED" });
    expect(await queued).toMatchObject({ code: "ASSET_TRANSFER_CANCELLED" });
    expect(queuedCancelled).toBe(true);
    expect(await transfers.get("shared-cancel")).toMatchObject({ status: "cancelled" });
  } finally {
    released.resolve();
    await state.close();
  }
});

test("a published file repairs an interrupted Records completion receipt after restart", async () => {
  const state = await recordStorageFixture();
  let sqlite: Database | undefined;
  try {
    const transfers = state.records.forAssetTransfers(state.owner);
    const expected = asset("complete bytes");
    await transfers.begin("receipt", expected);
    await transfers.append("receipt", 0, bytes("complete bytes"));
    sqlite = new Database(join(state.home, "records", "p", "project.db"));
    sqlite.exec(
      "CREATE TRIGGER deny_asset_receipt BEFORE INSERT ON outcomes WHEN NEW.status = 'asset-complete' BEGIN SELECT RAISE(ABORT, 'asset receipt denied'); END",
    );
    await expect(transfers.complete("receipt")).rejects.toThrow("asset receipt denied");
    expect(await new Response(await transfers.read(expected)).text()).toBe("complete bytes");
    sqlite.exec("DROP TRIGGER deny_asset_receipt");
    sqlite.close();
    sqlite = undefined;
    await state.reopen();
    const recovered = state.records.forAssetTransfers(state.owner);
    expect(await recovered.get("receipt")).toEqual({ status: "complete", operationId: "receipt", asset: expected });
    expect(await recovered.complete("receipt")).toMatchObject({ status: "complete", asset: expected });
  } finally {
    sqlite?.close();
    await state.close();
  }
});

test("project teardown closes a retained asset stream before removing its space", async () => {
  const state = await recordStorageFixture();
  try {
    const assets = state.records.forAssets(state.owner);
    const reference = await assets.stage({ operationId: "reader", source: new Blob([new Uint8Array(128 * 1024)]) });
    const stream = await assets.read(reference);
    state.local.projects.remove("p");
    await state.records.projectDeleted("p");
    await expect(stream.getReader().read()).rejects.toThrow("closed");
    await expect(assets.read(reference)).rejects.toThrow("not found");
  } finally {
    await state.close();
  }
});

test("asset cancellation admitted before manager close persists while new cancellation is refused", async () => {
  const state = await recordStorageFixture();
  const waiting = Promise.withResolvers<void>();
  const released = Promise.withResolvers<void>();
  let pulls = 0;
  const source = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        if (!pulls++) controller.enqueue(new TextEncoder().encode("first"));
        else {
          waiting.resolve();
          await released.promise;
        }
      },
      cancel() {
        released.resolve();
      },
    },
    { highWaterMark: 0 },
  );
  try {
    const transfers = state.records.forAssetTransfers(state.owner);
    await transfers.begin("closing-cancel", asset("firstsecond"));
    const upload = transfers.append("closing-cancel", 0, source).catch((error: unknown) => error);
    await waiting.promise;
    const cancellation = transfers.cancel("closing-cancel");
    const closing = state.records.close();
    try {
      expect(await cancellation).toMatchObject({ status: "cancelled" });
      expect(await upload).toMatchObject({ code: "ASSET_TRANSFER_CANCELLED" });
    } finally {
      await closing;
    }
    await expect(transfers.cancel("closing-cancel")).rejects.toThrow();
    await state.reopen();
    expect(await state.records.forAssetTransfers(state.owner).get("closing-cancel")).toMatchObject({
      status: "cancelled",
    });
  } finally {
    released.resolve();
    await state.close();
  }
});

test("an aborted asset consumer can cancel its durable partial transfer", async () => {
  const state = await recordStorageFixture();
  const consumer = new AbortController();
  try {
    const transfers = state.records.forAssetTransfers({ ...state.owner, signal: consumer.signal });
    await transfers.begin("consumer-cleanup", asset("complete"));
    await transfers.append("consumer-cleanup", 0, bytes("part"));
    consumer.abort();
    expect(await transfers.cancel("consumer-cleanup")).toMatchObject({ status: "cancelled" });
    expect(await state.records.forAssetTransfers(state.owner).get("consumer-cleanup")).toMatchObject({
      status: "cancelled",
    });
  } finally {
    await state.close();
  }
});
