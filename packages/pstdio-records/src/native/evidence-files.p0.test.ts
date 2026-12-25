import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { openStore } from "../store/store";
import { type NativeEvidenceScope, nativeAuthorityId } from "./binding";
import { NativeEvidenceFiles } from "./evidence-files";
import { createNativeEvidenceIO } from "./evidence-io";
import { NativeEvidenceUnavailable, nativeEvidenceKey } from "./evidence-types";

const scope: NativeEvidenceScope = {
  localAuthorityId: nativeAuthorityId("home", "exact-project-space", "device"),
  field: {
    projectId: "project",
    spaceKey: "exact-project-space",
    ownerId: "example",
    itemId: "example:item",
    kind: "example/item",
    path: "/body",
    lifetime: "source-lifetime",
  },
};

test("immutable native evidence reopens by exact scope and survives referenced/incomplete reconciliation", async () => {
  const root = await mkdtemp(join(tmpdir(), "native-evidence-"));
  let files = new NativeEvidenceFiles(root);
  try {
    const input = Buffer.from("original causal history");
    const preparing = files.prepare(scope, "basis", input);
    input.fill(0);
    const lease = await preparing;
    const ref = lease.ref;
    expect(Buffer.from(lease.read()).toString()).toBe("original causal history");
    const path = join(root, "records-native-evidence", ref.scope, `${ref.sha256}.checkpoint`);
    if (process.platform !== "win32") expect((await stat(path)).mode & 0o777).toBe(0o600);
    lease.release();
    expect(() => lease.read()).toThrow();
    await files.close();
    files = new NativeEvidenceFiles(root);
    const reopened = files.leaseSync(scope, ref);
    expect(Buffer.from(reopened.read()).toString()).toBe("original causal history");
    reopened.release();
    expect(() =>
      files.leaseSync({ ...scope, localAuthorityId: nativeAuthorityId("other", "space", "device") }, ref),
    ).toThrow(NativeEvidenceUnavailable);
    expect(await files.reconcile(scope, async () => ({ complete: false, references: new Map() }))).toEqual({
      complete: false,
      removed: 0,
    });
    expect(
      await files.reconcile(scope, async () => ({
        complete: true,
        references: new Map([[nativeEvidenceKey(ref), ref]]),
      })),
    ).toEqual({ complete: true, removed: 0 });
    expect(await files.reconcile(scope, async () => ({ complete: true, references: new Map() }))).toEqual({
      complete: true,
      removed: 1,
    });
    await expect(readFile(path)).rejects.toMatchObject({ code: "ENOENT" });
  } finally {
    await files.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("cleanup sees native preparation before its returned lease and close joins its admitted I/O", async () => {
  const root = await mkdtemp(join(tmpdir(), "native-preparation-"));
  const io = createNativeEvidenceIO(root);
  const published = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const files = new NativeEvidenceFiles(root, {
    ...io,
    async publish(...args) {
      await io.publish(...args);
      published.resolve();
      await release.promise;
    },
  });
  const pending = files.prepare(scope, "graph", Buffer.from("not yet acknowledged"));
  const outcome = pending.then(
    () => undefined,
    (error: unknown) => error,
  );
  try {
    await published.promise;
    expect(await files.reconcile(scope, async () => ({ complete: true, references: new Map() }))).toEqual({
      complete: true,
      removed: 0,
    });
    let closed = false;
    const closing = files.close().then(() => {
      closed = true;
    });
    await setImmediate();
    expect(closed).toBe(false);
    release.resolve();
    expect(await outcome).toBeInstanceOf(Error);
    await closing;
    expect(closed).toBe(true);
    const reopened = new NativeEvidenceFiles(root);
    try {
      expect(await reopened.reconcile(scope, async () => ({ complete: true, references: new Map() }))).toEqual({
        complete: true,
        removed: 1,
      });
    } finally {
      await reopened.close();
    }
  } finally {
    release.resolve();
    await outcome;
    await files.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("a referenced damaged native version remains unavailable and is retained for recovery", async () => {
  const root = await mkdtemp(join(tmpdir(), "native-damage-"));
  const files = new NativeEvidenceFiles(root);
  try {
    const prepared = await files.prepare(scope, "basis", Buffer.from("accepted basis"));
    const ref = prepared.ref;
    prepared.release();
    const path = join(root, "records-native-evidence", ref.scope, `${ref.sha256}.checkpoint`);
    await writeFile(path, "interrupted file");
    expect(() => files.leaseSync(scope, ref)).toThrow(NativeEvidenceUnavailable);
    expect(
      await files.reconcile(scope, async () => ({
        complete: true,
        references: new Map([[nativeEvidenceKey(ref), ref]]),
      })),
    ).toEqual({ complete: true, removed: 0 });
    expect(await readFile(path, "utf8")).toBe("interrupted file");
  } finally {
    await files.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("native close joins reconciliation and filesystem preparation failure releases its owner", async () => {
  const root = await mkdtemp(join(tmpdir(), "native-reconcile-"));
  const files = new NativeEvidenceFiles(root);
  const captured = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const reconciliation = files.reconcile(scope, async () => {
    captured.resolve();
    await release.promise;
    return { complete: false, references: new Map() };
  });
  const result = reconciliation.then(
    () => undefined,
    (error: unknown) => error,
  );
  try {
    await captured.promise;
    let closed = false;
    const closing = files.close().then(() => {
      closed = true;
    });
    await setImmediate();
    expect(closed).toBe(false);
    release.resolve();
    expect(await result).toBeInstanceOf(Error);
    await closing;
    const blockedRoot = join(root, "not-a-directory");
    await writeFile(blockedRoot, "file");
    const blocked = new NativeEvidenceFiles(blockedRoot);
    try {
      await expect(blocked.prepare(scope, "basis", Buffer.from("draft"))).rejects.toMatchObject({ code: "ENOTDIR" });
    } finally {
      await blocked.close();
    }
  } finally {
    release.resolve();
    await result;
    await files.close();
    await rm(root, { recursive: true, force: true });
  }
});

test("durable publication during reconciliation keeps a released admission root", async () => {
  const root = await mkdtemp(join(tmpdir(), "native-publish-during-gc-"));
  const io = createNativeEvidenceIO(root);
  const captured = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const files = new NativeEvidenceFiles(root, {
    ...io,
    async entries(scope) {
      const entries = await io.entries(scope);
      captured.resolve();
      await release.promise;
      return entries;
    },
  });
  const store = openStore({ path: join(root, "state.db"), schema: {} });
  const lease = await files.prepare(scope, "basis", Buffer.from("accepted native basis"));
  const ref = lease.ref;
  const key = nativeEvidenceKey(ref);
  const sweeping = files.reconcile(scope, async () => {
    const stored = store.staged("native-reference", key);
    return { complete: true, references: new Map(stored ? [[key, ref]] : []) };
  });
  try {
    await captured.promise;
    store.plan("commit", () => ({
      batch: { stagedAdd: [{ owner: "native-reference", operation: key, expected: [ref.sha256] }] },
      value: undefined,
    }));
    await store.durable();
    lease.release();
    release.resolve();
    expect(await sweeping).toEqual({ complete: true, removed: 0 });
    expect(store.staged("native-reference", key)?.expected).toEqual([ref.sha256]);
    const retained = files.leaseSync(scope, ref);
    try {
      expect(Buffer.from(retained.read()).toString()).toBe("accepted native basis");
    } finally {
      retained.release();
    }
  } finally {
    lease.release();
    release.resolve();
    await sweeping;
    await files.close();
    store.close();
    await rm(root, { recursive: true, force: true });
  }
});
