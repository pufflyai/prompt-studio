import { afterEach, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { assetBytePaths } from "../storage/asset-byte-paths";
import { createAssetBytesStorage } from "./asset-bytes";
import { importAssetTransfer } from "./import-asset-version";

const roots: string[] = [];
const scope = { workbenchId: "shared", extensionId: "example" };
const stream = (value: string) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(value));
      controller.close();
    },
  });
const reference = (value: string) => ({
  sha256: createHash("sha256").update(value).digest("hex"),
  byteLength: Buffer.byteLength(value),
  mediaType: "application/octet-stream",
});

afterEach(async () => {
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

test("partial asset bytes survive reopening and publish only after complete verification", async () => {
  const root = await mkdtemp(join(tmpdir(), "pstdio-assets-"));
  roots.push(root);
  const asset = reference("abcdef");
  const first = createAssetBytesStorage(root);
  expect(await first.append(scope, "upload", 0, stream("abc"))).toBe(3);
  const reopened = createAssetBytesStorage(root);
  expect(await reopened.progress(scope, "upload")).toBe(3);
  expect(await reopened.publish(scope, "upload", asset).catch((error: unknown) => error)).toBeInstanceOf(Error);
  expect(await reopened.open(scope, asset).catch((error: unknown) => error)).toBeInstanceOf(Error);
  expect(await reopened.append(scope, "upload", 3, stream("def"))).toBe(6);
  expect(await reopened.publish(scope, "upload", asset)).toEqual(asset);
  expect(await new Response(await reopened.open(scope, asset)).text()).toBe("abcdef");
  expect(
    await reopened.open({ ...scope, workbenchId: "other" }, asset).catch((error: unknown) => error),
  ).toBeInstanceOf(Error);
  expect(
    await reopened.open({ ...scope, extensionId: "other" }, asset).catch((error: unknown) => error),
  ).toBeInstanceOf(Error);
});

test("integrity failure keeps staged bytes without publishing a readable version", async () => {
  const root = await mkdtemp(join(tmpdir(), "pstdio-assets-"));
  roots.push(root);
  const storage = createAssetBytesStorage(root);
  const asset = reference("correct");
  await storage.append(scope, "upload", 0, stream("invalid"));
  expect(await storage.publish(scope, "upload", asset).catch((error: unknown) => error)).toBeInstanceOf(Error);
  expect(await storage.open(scope, asset).catch((error: unknown) => error)).toBeInstanceOf(Error);
  expect(await storage.progress(scope, "upload")).toBe(7);
});

test("renamed owners can read existing versions and resume uploads under the former identity", async () => {
  const root = await mkdtemp(join(tmpdir(), "pstdio-assets-"));
  roots.push(root);
  const legacy = { ...scope, extensionId: "example.previous" };
  const renamed = { ...scope, extensionId: "example.current" };
  const stored = reference("saved attachment");
  const pending = reference("in progress");
  const before = createAssetBytesStorage(root);
  await before.append(legacy, "saved", 0, stream("saved attachment"));
  await before.publish(legacy, "saved", stored);
  await before.append(legacy, "pending", 0, stream("in "));
  await before.append(legacy, "cancel", 0, stream("discard"));

  const upgraded = createAssetBytesStorage(root, (id: string) =>
    id === renamed.extensionId ? legacy.extensionId : id,
  );
  await upgraded.verify(renamed, stored);
  expect(await new Response(await upgraded.open(renamed, stored)).text()).toBe("saved attachment");
  expect(await upgraded.progress(renamed, "pending")).toBe(3);
  await upgraded.append(renamed, "pending", 3, stream("progress"));
  await upgraded.publish(renamed, "pending", pending);
  expect(await new Response(await before.open(renamed, pending)).text()).toBe("in progress");
  expect(await before.progress(legacy, "pending")).toBe(0);
  await upgraded.removeTransfer(renamed, "cancel");
  expect(await before.progress(legacy, "cancel")).toBe(0);
  await expect(upgraded.open({ ...renamed, workbenchId: "unrelated" }, stored)).rejects.toThrow();
});

test("publication storage failures retain recoverable staged bytes without exposing a version", async () => {
  const root = await mkdtemp(join(tmpdir(), "pstdio-assets-"));
  roots.push(root);
  const storage = createAssetBytesStorage(root);
  const asset = reference("recoverable");
  await storage.append(scope, "upload", 0, stream("recoverable"));
  const versions = dirname(assetBytePaths(root, scope).version(asset.sha256));
  await mkdir(dirname(versions), { recursive: true });
  await writeFile(versions, "Unavailable storage directory");
  expect(await storage.publish(scope, "upload", asset).catch((error: unknown) => error)).toBeInstanceOf(Error);
  expect(await storage.open(scope, asset).catch((error: unknown) => error)).toBeInstanceOf(Error);
  expect(await storage.progress(scope, "upload")).toBe(asset.byteLength);
  await rm(versions);
  await storage.publish(scope, "upload", asset);
  expect(await new Response(await storage.open(scope, asset)).text()).toBe("recoverable");
});

test("upload bytes reach local storage before the next source chunk is requested", async () => {
  const root = await mkdtemp(join(tmpdir(), "pstdio-assets-"));
  roots.push(root);
  const storage = createAssetBytesStorage(root);
  const first = new Uint8Array(64 * 1024).fill(1);
  let chunks = 0;
  let progressBeforeSecondChunk = 0;
  const source = new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        chunks++;
        if (chunks === 1) controller.enqueue(first);
        else {
          progressBeforeSecondChunk = await storage.progress(scope, "streaming");
          controller.enqueue(new Uint8Array(64 * 1024).fill(2));
          controller.close();
        }
      },
    },
    { highWaterMark: 0 },
  );
  expect(await storage.append(scope, "streaming", 0, source)).toBe(128 * 1024);
  expect(progressBeforeSecondChunk).toBe(first.byteLength);
});

test("internal download prefixes survive public cancellation and publish verified bytes only to their bound owner", async () => {
  const root = await mkdtemp(join(tmpdir(), "pstdio-assets-"));
  roots.push(root);
  const internal = {
    ...scope,
    extensionId: JSON.stringify(["records-internal", "cipher-transfer", scope.extensionId]),
  };
  const operation = "same-guessed-operation";
  const asset = reference("download");
  const first = createAssetBytesStorage(root);
  await first.append(internal, operation, 0, stream("down"));
  await first.append(scope, operation, 0, stream("public"));
  await first.removeTransfer(scope, operation);
  const reopened = createAssetBytesStorage(root);
  expect(await reopened.progress(internal, operation)).toBe(4);
  expect(await reopened.progress(scope, operation)).toBe(0);
  await reopened.append(internal, operation, 4, stream("load"));
  await expect(reopened.publishFrom(internal, operation, scope, asset, AbortSignal.abort())).rejects.toMatchObject({
    name: "AbortError",
  });
  expect(await reopened.progress(internal, operation)).toBe(8);
  await expect(reopened.publishFrom(internal, operation, { ...scope, workbenchId: "another" }, asset)).rejects.toThrow(
    "project",
  );
  expect(await reopened.publishFrom(internal, operation, scope, asset)).toEqual(asset);
  expect(await new Response(await reopened.open(scope, asset)).text()).toBe("download");
  expect(await reopened.progress(internal, operation)).toBe(0);
  await expect(reopened.open(internal, asset)).rejects.toThrow();
});

test("asset collection and owner cleanup require ordinary storage ancestors", async () => {
  const temp = await mkdtemp(join(tmpdir(), "pstdio-asset-paths-"));
  roots.push(temp);
  const root = join(temp, "storage");
  const directory = join(temp, "separate");
  await Promise.all([mkdir(root), mkdir(directory)]);
  await symlink(directory, join(root, "asset-bytes"), "junction");
  const bytes = createAssetBytesStorage(root);
  await expect(bytes.removeUnreachableVersion(scope, reference("unavailable").sha256, Date.now())).rejects.toThrow(
    "ordinary host-owned directories",
  );
  await expect(bytes.purgeOwner(scope)).rejects.toThrow("ordinary host-owned directories");
  expect(await readdir(directory)).toEqual([]);
});

test("transfer import resumes a matching prefix and refuses to append to conflicting bytes", async () => {
  const root = await mkdtemp(join(tmpdir(), "pstdio-assets-"));
  roots.push(root);
  const bytes = createAssetBytesStorage(root);
  const core = { ...scope, extensionId: "core" };
  const expected = reference("abcdef");
  const resume = () => importAssetTransfer(root, scope.workbenchId, scope.extensionId, "core", expected, "upload");
  await bytes.append(scope, "upload", 0, stream("abc"));
  await bytes.append(core, "upload", 0, stream("x"));
  await expect(resume()).rejects.toThrow("Asset integrity mismatch");
  expect(await bytes.progress(core, "upload")).toBe(1);

  await bytes.removeTransfer(core, "upload");
  await bytes.append(core, "upload", 0, stream("ab"));
  await resume();
  expect(await bytes.progress(core, "upload")).toBe(3);
  await bytes.append(core, "upload", 3, stream("def"));
  expect(await bytes.publish(core, "upload", expected)).toEqual(expected);
  expect(await bytes.progress(scope, "upload")).toBe(3);
});

test("transfer import rejects a damaged published version even with a resumable upload", async () => {
  const root = await mkdtemp(join(tmpdir(), "pstdio-assets-"));
  roots.push(root);
  const bytes = createAssetBytesStorage(root);
  const asset = reference("abcdef");
  const source = assetBytePaths(root, scope);
  await mkdir(source.versions, { recursive: true });
  await writeFile(source.version(asset.sha256), "broken");
  await bytes.append(scope, "upload", 0, stream("abc"));
  await expect(
    importAssetTransfer(root, scope.workbenchId, scope.extensionId, "core", asset, "upload"),
  ).rejects.toThrow("Asset integrity mismatch");
});
