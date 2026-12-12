import { expect, test } from "bun:test";
import { copyFile, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { openConnectionSecretMetadata } from "../../features/extensions/connection-secret-metadata";
import { createKeychainConnectionSecretStore } from "../../features/extensions/keychain-connection-secret-store";
import { createNativeIssuerFallback } from "./fallback";
import { issuerFixture, issuerScope } from "./issuer.fixture";
import type { NativeFallbackReason, NativeIssuerRef } from "./types";

test("a native issuer reopens from a durable ref and signs only in its exact authority", async () => {
  const fixture = await issuerFixture();
  try {
    const first = fixture.open();
    expect(await first.status()).toMatchObject({ mode: "keychain", reason: undefined });
    const lease = await first.prepareAbsent(issuerScope);
    const ref = lease.ref;
    const context = { sourceRevision: 7, field: issuerScope.field, requiredProof: "immutable-file-ref" };
    const signed = lease.sign(context);
    expect(lease.verify(signed)).toEqual(context);
    expect(() => lease.verify({ ...signed, body: JSON.stringify({ ...context, sourceRevision: 8 }) })).toThrow();
    await fixture.publish(ref);
    await first.markPublished(lease);
    lease.release();
    expect(() => lease.sign(context)).toThrow();
    await first.close();

    const stored = JSON.parse(fixture.store.staged("native-issuer-ref", ref.scopeId)!.expected[0]!) as NativeIssuerRef;
    expect(stored).toEqual(ref);
    const reopened = fixture.open();
    await reopened.status();
    const writes = fixture.writes.length;
    const restored = await reopened.prepareExisting(issuerScope, stored);
    expect(restored.ref).toEqual(ref);
    expect(restored.verify(signed)).toEqual(context);
    expect(fixture.writes.length).toBe(writes);
    restored.release();
    await expect(
      reopened.prepareExisting({ ...issuerScope, replicaId: "another-replica" }, stored),
    ).rejects.toMatchObject({ reason: "foreign" });
    await expect(reopened.prepareAbsent(issuerScope)).rejects.toMatchObject({ reason: "provisioning" });
  } finally {
    await fixture.close();
  }
});

test("a missing existing key stays unavailable without replacement or fallback issuance", async () => {
  const fixture = await issuerFixture();
  try {
    const first = fixture.open();
    const lease = await first.prepareAbsent(issuerScope);
    const ref = lease.ref;
    await fixture.publish(ref);
    await first.markPublished(lease);
    lease.release();
    await first.close();
    for (const key of fixture.entries.keys()) if (key.includes(ref.secretRef)) fixture.entries.delete(key);
    const reopened = fixture.open({ env: { PSTDIO_SECRET_STORE: "file" } });
    await reopened.status();
    const before = fixture.writes.length;
    await expect(reopened.prepareExisting(issuerScope, ref)).rejects.toMatchObject({ reason: "missing" });
    expect(fixture.writes.length).toBe(before);
    expect(await createNativeIssuerFallback(fixture.root).get(ref.secretRef)).toBeNull();
    expect(fixture.store.staged("native-issuer-ref", ref.scopeId)?.expected).toEqual([JSON.stringify(ref)]);
    expect(await reopened.reconcile(async () => ({ complete: true, refs: new Set([ref.secretRef]) }))).toEqual({
      complete: true,
      removed: 0,
    });
  } finally {
    await fixture.close();
  }
});

test("the reported private fallback migrates the same issuer only after protected readback", async () => {
  const fixture = await issuerFixture();
  const reasons: NativeFallbackReason[] = [];
  try {
    const fallbackOwner = fixture.open({ env: { PSTDIO_SECRET_STORE: "file" }, onFallback: (r) => reasons.push(r) });
    const lease = await fallbackOwner.prepareAbsent(issuerScope);
    const ref = lease.ref;
    const signed = lease.sign({ revision: 1 });
    await fixture.publish(ref);
    await fallbackOwner.markPublished(lease);
    lease.release();
    await fallbackOwner.close();
    const fallback = createNativeIssuerFallback(fixture.root);
    const original = await fallback.get(ref.secretRef);
    expect(original).not.toBeNull();
    expect(reasons).toEqual(["configured_file"]);
    if (process.platform !== "win32")
      expect((await stat(join(fixture.root, "native-issuer-secrets", `${ref.secretRef}.secret`))).mode & 0o777).toBe(
        0o600,
      );

    const get = fixture.provider.get;
    fixture.provider.get = async (entry) => (entry.name.endsWith(`:${ref.secretRef}`) ? null : get(entry));
    const migrating = fixture.open();
    await expect(migrating.prepareExisting(issuerScope, ref)).rejects.toThrow();
    expect(await fallback.get(ref.secretRef)).toBe(original);
    fixture.provider.get = get;
    const [restored, parallel] = await Promise.all([
      migrating.prepareExisting(issuerScope, ref),
      migrating.prepareExisting(issuerScope, ref),
    ]);
    expect(restored.ref).toEqual(ref);
    expect(restored.verify(signed)).toEqual({ revision: 1 });
    expect(parallel.verify(signed)).toEqual({ revision: 1 });
    restored.release();
    parallel.release();
    expect(await fallback.get(ref.secretRef)).toBeNull();
    const inventory = JSON.parse(await readFile(join(fixture.root, "native-issuer-inventory.json"), "utf8"));
    expect(inventory.entries[0].mode).toBe("keychain");
    expect(await readFile(join(fixture.root, "native-issuer-keychain.json"), "utf8")).not.toContain(original!);
  } finally {
    await fixture.close();
  }
});

test("a copied home's fresh authority preserves foreign lineage without importing its contexts", async () => {
  const original = await issuerFixture();
  const copied = await issuerFixture();
  try {
    const source = original.open();
    const issued = await source.prepareAbsent(issuerScope);
    const oldRef = issued.ref;
    const oldSigned = issued.sign({ revision: 1 });
    await original.publish(oldRef);
    await source.markPublished(issued);
    issued.release();
    await source.close();
    for (const name of ["native-issuer-keychain.json", "native-issuer-inventory.json"])
      await copyFile(join(original.root, name), join(copied.root, name));
    const destination = copied.open({ provider: original.provider });
    await expect(destination.prepareExisting(issuerScope, oldRef)).rejects.toMatchObject({ reason: "foreign" });
    const fresh = await destination.prepareAbsent(issuerScope);
    expect(fresh.ref.homeId).not.toBe(oldRef.homeId);
    expect(fresh.ref.localAuthorityId).not.toBe(oldRef.localAuthorityId);
    expect(() => fresh.verify(oldSigned)).toThrow();
    const freshRef = fresh.ref;
    fresh.release();
    expect(await destination.reconcile(async () => ({ complete: true, refs: new Set([freshRef.secretRef]) }))).toEqual({
      complete: true,
      removed: 0,
    });
    const retained = JSON.parse(await readFile(join(copied.root, "native-issuer-inventory.json"), "utf8"));
    expect(retained.entries.some((entry: { ref: NativeIssuerRef }) => entry.ref.secretRef === oldRef.secretRef)).toBe(
      true,
    );
    const sourceReopen = original.open();
    const originalSigner = await sourceReopen.prepareExisting(issuerScope, oldRef);
    expect(originalSigner.verify(oldSigned)).toEqual({ revision: 1 });
    originalSigner.release();
  } finally {
    await Promise.all([original.close(), copied.close()]);
  }
});

test("native protected keys and ordinary connection credentials have separate purposes", async () => {
  const fixture = await issuerFixture();
  try {
    const owner = fixture.open();
    const lease = await owner.prepareAbsent(issuerScope);
    const signed = lease.sign({ revision: 1 });
    const metadata = await openConnectionSecretMetadata(fixture.root);
    const connections = createKeychainConnectionSecretStore({ metadata, provider: fixture.provider });
    await connections.set("ordinary-connection-value", lease.ref.secretRef);
    expect(await connections.get(lease.ref.secretRef)).toBe("ordinary-connection-value");
    expect(lease.verify(signed)).toEqual({ revision: 1 });
    const loaded = await owner.prepareExisting(issuerScope, lease.ref);
    expect(loaded.verify(signed)).toEqual({ revision: 1 });
    loaded.release();
    lease.release();
  } finally {
    await fixture.close();
  }
});
