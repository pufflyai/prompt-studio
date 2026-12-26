import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fingerprintExtensionSource, hashExtensionSource } from "pst-extensions/authoring";
import { createWorkerHandler } from "./extension-preparation-dispatch";

test("source discovery and verification run without loading the installer or compiler", async () => {
  const root = mkdtempSync(join(tmpdir(), "preparation-discovery-"));
  const sourcePath = join(root, "example");
  const pending = join(root, "unfinished");
  const handle = createWorkerHandler(async () => {
    throw new Error("unexpected preparation import");
  });
  const { signal } = new AbortController();
  try {
    mkdirSync(sourcePath);
    mkdirSync(pending);
    writeFileSync(join(sourcePath, "index.ts"), "export const version = 1;");
    writeFileSync(join(pending, ".pstdio-installing"), "");
    expect(await handle("source.list", { root }, signal)).toEqual({ rootExists: true, paths: [sourcePath] });
    expect(await handle("source.discover", { root }, signal)).toEqual([sourcePath, pending]);
    expect(await handle("source.hash", { sourcePath }, signal)).toBe(hashExtensionSource(sourcePath));
    expect(await handle("source.fingerprint", { sourcePaths: [sourcePath] }, signal)).toEqual([
      fingerprintExtensionSource(sourcePath),
    ]);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

test("canceling a preparation job during module loading prevents a late install", async () => {
  const controller = new AbortController();
  const gate = Promise.withResolvers<void>();
  let ran = false;
  const handle = createWorkerHandler(async () => {
    await gate.promise;
    return {
      handlePreparationTask: async () => {
        ran = true;
      },
    };
  });
  const job = handle("install", {}, controller.signal);
  controller.abort();
  gate.resolve();
  await expect(job).rejects.toBe(controller.signal.reason);
  expect(ran).toBe(false);
});

test("requested operations preserve the caller's task, input, signal and result", async () => {
  const handle = createWorkerHandler(async () => ({
    handlePreparationTask: async (task, input, signal) => ({ task, input, signal }),
  }));
  const { signal } = new AbortController();
  const input = { path: "example" };
  expect(await handle("install.fingerprint", input, signal)).toEqual({ task: "install.fingerprint", input, signal });
});
