import { expect, test } from "bun:test";
import { nativeInventorySql } from "../store/native-metadata";
import { openStore } from "../store/store";
import { nativeAuthorityId } from "./binding";
import { NativeOverlay, nativeInventory } from "./metadata";
import type { NativeSource } from "./metadata-types";
import { captureNativeStoreReferences } from "./reachability";

test("typed native inventory pages across absent items and every authority using the staged primary key", () => {
  const store = openStore({ path: ":memory:", schema: {} });
  try {
    const sources = Array.from({ length: 201 }, (_, index) => {
      const id = `source-${String(index).padStart(3, "0")}`;
      const home = index % 2 ? "original-home" : "foreign-home";
      const authority = nativeAuthorityId(home, "exact-private-origin-and-account", "replica");
      return {
        format: 1,
        type: "native-source",
        id,
        revision: 1,
        localAuthorityId: authority,
        active: index % 3 !== 0,
        generation: `generation-${index}`,
        binding: {
          projectId: "project",
          spaceKey: "exact-private-origin-and-account",
          ownerId: "example",
          itemId: `absent-${index % 4}`,
          kind: "example/item",
          path: "/body",
          lifetime: `lifetime-${index}`,
        },
        issuer: {
          format: 1,
          homeId: home,
          localAuthorityId: authority,
          scopeId: id,
          issuerId: `issuer-${index}`,
          keyId: `key-${index}`,
          secretRef: `opaque-native-ref-${index}`,
          keyCheck: `check-${index}`,
        },
      } satisfies NativeSource;
    });
    store.plan("commit", (read) => {
      const overlay = new NativeOverlay(read);
      for (const row of sources) overlay.put(row);
      return { batch: overlay.patch(), value: undefined };
    });
    expect(store.count()).toBe(0);
    expect([...nativeInventory(store, "native-source")].map((row) => row.id).sort()).toEqual(
      sources.map((row) => row.id).sort(),
    );
    store.reset({});
    const roots = captureNativeStoreReferences(store);
    expect(roots.issuers.size).toBe(201);
    expect(new Set([...roots.issuers.values()].map((issuer) => issuer.homeId))).toEqual(
      new Set(["original-home", "foreign-home"]),
    );
    expect(roots.scopes.size).toBe(201);
    const plan = store.idx.db
      .query<{ detail: string }, [string, string, string, string]>(`EXPLAIN QUERY PLAN ${nativeInventorySql}`)
      .all('["records-internal","native-source",', '["records-internal","native-source",\uffff', "", "")
      .map((row) => row.detail)
      .join("\n");
    expect(plan).toContain("SEARCH staged");
    expect(plan).not.toContain("USE TEMP B-TREE");
  } finally {
    store.close();
  }
});
