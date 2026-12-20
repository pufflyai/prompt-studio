import { expect, test } from "bun:test";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { StorageRevisionChangedError } from "pst-sync";
import { storageRecordId } from "pst-sync/records";
import { createWorkspaceContextFixture } from "../../features/extensions/workspace-context.test-fixture";
import { createSqliteRecordsFixture } from "../../test-utils/sqlite-records.fixture";
import { resolveNativeLoadedSource, resolveNativeSource } from "../native-documents/source-binding";

test("Records native grants require complete text, the same observed field revision and a declared collaborative path", async () => {
  const manager = createSqliteRecordsFixture();
  const host = await createWorkspaceContextFixture();
  const owner = { workbenchId: "p", extensionId: "example.notes" };
  const scope = { projectId: "p", ownerId: owner.extensionId };
  const source = { kind: "record" as const, recordId: "a", field: "/body" };
  const input = { source, owner, content: "é".repeat(680000), versions: {} };
  const deps = {
    ...host.deps,
    extensionApiMode: recordsExtensionApi,
    recordsService: manager.records,
    extensionStorageService: undefined,
  };
  try {
    await manager.records.registerKinds({ ...scope, kinds: { note: { text: ["/body", "/value/content"] } } });
    const records = manager.records.forOwner(scope);
    await records.commit({
      operationId: "seed",
      edits: [{ id: "a", kind: "note", replace: { body: input.content, title: "plain" } }],
    });
    const resolved = await resolveNativeLoadedSource(deps, input);
    expect(resolved.backingRecordId).toBe("a");
    expect((await resolveNativeSource(deps, owner, source)).lifetime).toBe(resolved.lifetime);
    await expect(resolveNativeLoadedSource(deps, { ...input, content: "partial" })).rejects.toThrow(
      "complete source bytes",
    );
    await expect(
      resolveNativeLoadedSource(deps, { ...input, source: { ...source, field: "/title" }, content: "plain" }),
    ).rejects.toThrow("declared");
    await expect(resolveNativeSource(deps, { ...owner, extensionId: "other" }, source)).rejects.toThrow();
    await records.commit({
      operationId: "edit",
      edits: [{ id: "a", kind: "note", replace: { body: "replacement", title: "plain" } }],
    });
    await expect(
      resolveNativeLoadedSource(deps, { ...input, content: "replacement", versions: resolved.fileStorageVersions }),
    ).rejects.toBeInstanceOf(StorageRevisionChangedError);
    const address = storageRecordId(["project", "p", "collection", "notes"], "a");
    await records.commit({
      operationId: "import",
      edits: [{ id: address, kind: "note", replace: { value: { content: "imported" } } }],
    });
    const prior = await resolveNativeLoadedSource(deps, {
      ...input,
      source: { kind: "collection", collection: "notes", id: "a", field: "/content" },
      content: "imported",
    });
    expect(prior.backingRecordId).toBe(address);
    expect(prior.documentKey).not.toBe(resolved.documentKey);
  } finally {
    await host.cleanup();
    await manager.close();
  }
});
