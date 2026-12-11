import { expect, test } from "bun:test";
import { access, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { cleanupRestrictedPi, createRestrictedPiRoot, restrictedPiDirectory } from "./restricted-cleanup";

const nativeTest = test.skipIf(process.platform !== "linux" && process.platform !== "darwin");
const exists = (path: string) =>
  access(path).then(
    () => true,
    () => false,
  );

nativeTest("orphan cleanup preserves a concurrent live owner in its exact authority directory", async () => {
  const ctx = { extensionId: "pstdio.harness-pi", projectId: crypto.randomUUID() };
  const directory = await restrictedPiDirectory(ctx);
  try {
    const live = await createRestrictedPiRoot(ctx, Date.now() + 10000);
    const orphan = join(directory, `run-2147483647-${"0".repeat(64)}-${Date.now() + 10000}-orphan`);
    await mkdir(orphan, { mode: 0o700 });
    await Promise.all([cleanupRestrictedPi(ctx), cleanupRestrictedPi(ctx)]);
    expect(await exists(live)).toBe(true);
    expect(await exists(orphan)).toBe(false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

nativeTest.each(["redirected", "file"])(
  "orphan cleanup refuses an unproven %s entry without following or deleting it",
  async (kind) => {
    const ctx = { extensionId: "pstdio.harness-pi", projectId: crypto.randomUUID() };
    const directory = await restrictedPiDirectory(ctx);
    const targetCtx = { ...ctx, projectId: crypto.randomUUID() };
    const target = await restrictedPiDirectory(targetCtx);
    const entry = join(directory, "run-unproven");
    try {
      const sentinel = join(target, "preserve.txt");
      await writeFile(sentinel, "Keep this unrelated owner.");
      if (kind === "redirected") await symlink(target, entry);
      else await writeFile(entry, "unproven");
      await expect(cleanupRestrictedPi(ctx)).rejects.toThrow("restricted_cleanup_owner_unproven");
      expect(await exists(sentinel)).toBe(true);
      expect(await exists(entry)).toBe(true);
    } finally {
      await rm(directory, { recursive: true, force: true });
      await rm(target, { recursive: true, force: true });
    }
  },
);
