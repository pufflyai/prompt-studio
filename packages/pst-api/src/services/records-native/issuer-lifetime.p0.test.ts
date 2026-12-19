import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";
import { issuerFixture, issuerScope } from "./issuer.fixture";
import type { NativeIssuerAllocation } from "./types";

test("native close drains a protected preparation admitted before its signer lease", async () => {
  const fixture = await issuerFixture();
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const set = fixture.provider.set;
  fixture.provider.set = async (entry) => {
    await set(entry);
    if (entry.name.includes("#")) {
      entered.resolve();
      await release.promise;
    }
  };
  const owner = fixture.open();
  const preparing = owner.prepareAbsent(issuerScope);
  const result = preparing.then(
    () => undefined,
    (error: unknown) => error,
  );
  try {
    await Promise.race([
      entered.promise,
      preparing.then(() => {
        throw new Error("Protected preparation completed before its controlled write");
      }),
    ]);
    let closed = false;
    const closing = owner.close().then(() => {
      closed = true;
    });
    await setImmediate();
    expect(closed).toBe(false);
    release.resolve();
    expect(await result).toBeInstanceOf(Error);
    await closing;
    expect(closed).toBe(true);
    expect([...fixture.store.scanAll()]).toEqual([]);
    fixture.provider.set = set;
    const reopened = fixture.open();
    expect(await reopened.reconcile(async () => ({ complete: false, refs: new Set() }))).toEqual({
      complete: false,
      removed: 0,
    });
    expect(await reopened.reconcile(async () => ({ complete: true, refs: new Set() }))).toEqual({
      complete: true,
      removed: 1,
    });
    expect(fixture.entries.size).toBe(0);
  } finally {
    release.resolve();
    await result;
    await fixture.close();
  }
});

test("failed protected provisioning is enumerable and removable without a public outcome", async () => {
  const fixture = await issuerFixture();
  const set = fixture.provider.set;
  fixture.provider.set = async (entry) => {
    await set(entry);
    if (entry.name.includes("#")) throw new Error("Protected provider write failed");
  };
  try {
    const owner = fixture.open();
    await expect(owner.prepareAbsent(issuerScope)).rejects.toThrow("Protected provider write failed");
    await owner.close();
    const inventory = JSON.parse(await readFile(join(fixture.root, "native-issuer-inventory.json"), "utf8"));
    const allocation = inventory.entries[0] as NativeIssuerAllocation;
    expect(allocation.phase).toBe("prepared");
    expect(fixture.store.staged("native-issuer-ref", allocation.ref.scopeId)).toBeUndefined();
    fixture.provider.set = set;
    const reopened = fixture.open();
    expect(await reopened.reconcile(async () => ({ complete: true, refs: new Set() }))).toEqual({
      complete: true,
      removed: 1,
    });
    expect(fixture.entries.size).toBe(0);
    const clean = JSON.parse(await readFile(join(fixture.root, "native-issuer-inventory.json"), "utf8"));
    expect(clean.entries).toEqual([]);
  } finally {
    await fixture.close();
  }
});

test("issuer cleanup retains an admitted ref published after its complete-home capture", async () => {
  const fixture = await issuerFixture();
  const captured = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const owner = fixture.open();
  const lease = await owner.prepareAbsent(issuerScope);
  const signed = lease.sign({ revision: 1 });
  const sweeping = owner.reconcile(async () => {
    const stored = fixture.store.staged("native-issuer-ref", lease.ref.scopeId);
    const refs = new Set(stored ? [lease.ref.secretRef] : []);
    captured.resolve();
    await release.promise;
    return { complete: true, refs };
  });
  try {
    await captured.promise;
    await fixture.publish(lease.ref);
    lease.release();
    release.resolve();
    expect(await sweeping).toEqual({ complete: true, removed: 0 });
    const restored = await owner.prepareExisting(issuerScope, lease.ref);
    expect(restored.verify(signed)).toEqual({ revision: 1 });
    await owner.markPublished(restored);
    restored.release();
  } finally {
    lease.release();
    release.resolve();
    await sweeping;
    await fixture.close();
  }
});

test("closing a native issuer during initialization drains it before any key is admitted", async () => {
  const fixture = await issuerFixture();
  try {
    const owner = fixture.open();
    await owner.close();
    await expect(owner.status()).rejects.toThrow();
    await expect(owner.prepareAbsent(issuerScope)).rejects.toThrow();
    expect(fixture.writes).toEqual([]);
    expect(fixture.entries.size).toBe(0);
  } finally {
    await fixture.close();
  }
});
