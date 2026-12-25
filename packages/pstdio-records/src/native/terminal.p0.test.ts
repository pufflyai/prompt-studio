import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyCanonical } from "../core/merge";
import { textEdit } from "../core/text";
import { LocalOrderer, Replica } from "../engine/replica";
import { openStore } from "../store/store";
import { type NativeFieldBinding, nativeAuthorityId, nativeEvidenceScope } from "./binding";
import { NativeOverlay, nativeInventory } from "./metadata";
import { captureNativeStoreReferences } from "./reachability";
import { nativeTerminalRecord } from "./terminal";

const schema = { "example/item": { text: ["/body"] } };
const binding: NativeFieldBinding = {
  projectId: "project",
  spaceKey: "shared",
  ownerId: "example",
  itemId: "item",
  kind: "example/item",
  path: "/body",
  lifetime: "existing-field",
};
const recordSource = (store: ReturnType<typeof openStore>) => {
  const localAuthorityId = nativeAuthorityId("home", binding.spaceKey, "device");
  const scopeId = nativeEvidenceScope({ field: binding, localAuthorityId });
  store.plan("commit", (read) => {
    const overlay = new NativeOverlay(read);
    overlay.put({
      format: 1,
      type: "native-source",
      id: scopeId,
      revision: 1,
      binding,
      localAuthorityId,
      active: false,
      generation: "original-source-generation",
      issuer: {
        format: 1,
        homeId: "home",
        localAuthorityId,
        scopeId,
        issuerId: "issuer",
        keyId: "key",
        secretRef: "opaque-protected-secret-reference",
        keyCheck: "check",
      },
    });
    return { batch: overlay.patch(), value: undefined };
  });
};

test("terminal knowledge reopens without a source, field proof or protected issuer root", async () => {
  const root = await mkdtemp(join(tmpdir(), "records-terminal-"));
  const path = join(root, "state.db");
  let store = openStore({ path, schema });
  try {
    const replica = new Replica({ store, device: "device", schema });
    replica.orderer = new LocalOrderer();
    replica.save([{ id: binding.itemId, kind: binding.kind, text: { "/body": textEdit(undefined, "abc", 1) } }]);
    recordSource(store);
    replica.save([{ id: binding.itemId, kind: binding.kind, del: true }]);
    await store.durable();
    expect(nativeTerminalRecord(store, binding)?.kind).toBe(binding.kind);
    store.plan("reset", (read) => {
      const overlay = new NativeOverlay(read);
      for (const source of nativeInventory(read, "native-source")) overlay.remove(source);
      return { batch: overlay.patch(), value: undefined };
    });
    await store.durable();
    store.close();
    store = openStore({ path, schema: {} });
    const roots = captureNativeStoreReferences(store);
    expect(roots.terminalRecords.size).toBe(1);
    expect([roots.references.size, roots.issuers.size, roots.scopes.size]).toEqual([0, 0, 0]);
    expect(store.count()).toBe(0);
    expect(nativeTerminalRecord(store, { ...binding, ownerId: "another-owner" })).toBeUndefined();
    expect(nativeTerminalRecord(store, { ...binding, spaceKey: "other-private-namespace" })).toBeUndefined();
  } finally {
    store.close();
    await rm(root, { force: true, recursive: true });
  }
});

test("terminal facts roll back with failed Core writes and preserve companion staging", () => {
  const store = openStore({ path: ":memory:", schema, groupCommit: false });
  try {
    const replica = new Replica({ store, device: "device", schema });
    replica.orderer = new LocalOrderer();
    replica.save([{ id: binding.itemId, kind: binding.kind, text: { "/body": textEdit(undefined, "abc", 1) } }]);
    recordSource(store);
    const live = store.get(binding.itemId)!;
    const change = { id: binding.itemId, kind: binding.kind, del: true as const };
    const save = { id: "delete", device: "device", base: live.rev, at: 1, changes: [change] };
    const deleted = applyCanonical(live, change, save, live.rev + 1).state!;
    store.idx.db.exec(
      "CREATE TRIGGER ordinary_write_failure BEFORE INSERT ON items WHEN NEW.id = 'fail' BEGIN SELECT RAISE(FAIL, 'ordinary write failed'); END",
    );
    expect(() => store.commit({ puts: [deleted, { ...live, id: "fail" }] })).toThrow("ordinary write failed");
    expect(nativeTerminalRecord(store, binding)).toBeUndefined();
    expect(store.get(binding.itemId)?.deleted).toBe(false);
    store.idx.db.exec("DROP TRIGGER ordinary_write_failure");
    store.commit({
      puts: [deleted],
      stagedAdd: [{ owner: "ordinary-asset-owner", operation: "transfer", expected: ["plain-asset-identity"] }],
    });
    expect(nativeTerminalRecord(store, binding)?.position).toBe(deleted.rev);
    expect(store.staged("ordinary-asset-owner", "transfer")?.expected).toEqual(["plain-asset-identity"]);
  } finally {
    store.close();
  }
});
