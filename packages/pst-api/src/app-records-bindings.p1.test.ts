import { expect, test } from "bun:test";
import { recordsExtensionApi } from "pstdio-api-contracts/extension-host";
import { createAppRecordsBindings } from "./app-records-bindings";
import { openPublishedCatalog } from "./features/extensions/publication/catalog";
import { listPublishedChoices, readPublishedChoice } from "./features/extensions/publication/catalog-access";
import { cachedManagedPublicationAsset } from "./features/extensions/publication/effective-set";
import { publishedSourceBaseline } from "./features/extensions/publication/source";
import { createSqliteRecordsFixture } from "./test-utils/sqlite-records.fixture";

const bindingsFor = (state: ReturnType<typeof createSqliteRecordsFixture>) =>
  createAppRecordsBindings({ records: state.records, core: state.core });

test("the common project information port reads and writes actual core records across restart", async () => {
  const state = createSqliteRecordsFixture();
  try {
    await bindingsFor(state).projectInfoService.write("p", {
      name: "Shared name",
      gitRemote: "https://example.test/team/project",
      composition: "{}",
    });
    expect(await bindingsFor(state).projectInfoService.read("p")).toEqual({
      name: "Shared name",
      gitRemote: "https://example.test/team/project",
      composition: "{}",
    });
    await state.restart();
    await bindingsFor(state).projectInfoService.write("p", { name: "Renamed" });
    expect(await bindingsFor(state).projectInfoService.read("p")).toEqual({
      name: "Renamed",
      gitRemote: "https://example.test/team/project",
      composition: "{}",
    });
  } finally {
    await state.close();
  }
});

test("host Activity binds numbered items to their declared storage kind and leaves virtual subjects unbound", async () => {
  const state = createSqliteRecordsFixture();
  try {
    await state.records.registerKinds({ projectId: "p", ownerId: "example.notes", kinds: { note: {} } });
    const bindings = bindingsFor(state);
    const numbered = await bindings.resourceNumberRecords.allocate({
      projectId: "p",
      extensionId: "example.notes",
      kind: "document",
      prefix: "D",
      operationId: "create-note",
      record: { kind: "note", value: { title: "Note" } },
    });
    const activity = bindings.resourceActivityStore("p");
    const resource = { projectId: "p", extensionId: "example.notes", type: "document", id: numbered.id };
    const author = { type: "user" as const, id: "alice", name: "Alice" };
    await activity.append(resource, { key: "note", kind: "comment", body: "Numbered" }, author);
    const linked = await state.records.referencePage({
      owner: { projectId: "p", ownerId: "core" },
      target: `example.notes:${numbered.id}`,
      dir: "in",
      source: { ownerId: "core", kind: "activity" },
      role: "subject",
      limit: 100,
    });
    expect(linked.rows).toHaveLength(1);
    await activity.append({ ...resource, id: "virtual" }, { key: "virtual", kind: "comment", body: "Virtual" }, author);
    expect((await activity.query({ ...resource, id: "virtual" })).items).toHaveLength(1);
    await state.records.forOwner({ projectId: "p", ownerId: "example.notes" }).commit({
      operationId: "delete-numbered-source",
      edits: [{ id: numbered.id, kind: "note", delete: true }],
    });
    await expect(activity.append(resource, { key: "missing", kind: "comment", body: "Gone" }, author)).rejects.toThrow(
      "resource_item_unavailable",
    );
  } finally {
    await state.close();
  }
});

test("publication callers use the real project core catalog and assets across restart without a legacy store", async () => {
  const state = createSqliteRecordsFixture();
  const deps = () => ({
    extensionApiMode: recordsExtensionApi,
    ...bindingsFor(state),
    accountService: {
      readManagedProjectPolicy: async () => [],
      canPublishProjectExtensions: async () => true,
    },
    get extensionStorageService(): never {
      throw new Error("Legacy storage must not open in Records mode");
    },
    get assetTransferService(): never {
      throw new Error("The core catalog owns its actual Records assets");
    },
  });
  try {
    const catalog = await openPublishedCatalog(deps(), "p");
    if (catalog.storage !== "records") throw new Error("Expected the Records catalog");
    const asset = await catalog.assets.stage({ operationId: "package", source: new Blob(["package bytes"]) });
    const absent = await readPublishedChoice(catalog, "alice.tool");
    await catalog.select(
      { extensionId: "alice.tool", version: "1.0.0", revision: asset.sha256, enabled: true },
      asset,
      { expectedRevision: absent.revision },
    );
    expect((await listPublishedChoices(catalog)).map((row) => row.extensionId)).toEqual(["alice.tool"]);
    const baseline = await publishedSourceBaseline(deps(), "p", `pstdio-published:${asset.sha256}`, {
      ...asset,
      sha256: "f".repeat(64),
    });
    expect(await baseline?.text()).toBe("package bytes");
    await catalog.assets.stage({ operationId: `team-managed:${asset.sha256}`, source: new Blob(["package bytes"]) });
    expect((await cachedManagedPublicationAsset(deps(), "p", asset.sha256))?.sha256).toBe(asset.sha256);
    await state.restart();
    const reopened = await openPublishedCatalog(deps(), "p");
    const selected = await readPublishedChoice(reopened, "alice.tool");
    expect(selected.publication?.revision).toBe(asset.sha256);
    if (reopened.storage !== "records") throw new Error("Expected the Records catalog");
    await reopened.setEnabled("alice.tool", false, { expectedRevision: selected.revision });
    expect((await readPublishedChoice(reopened, "alice.tool")).publication?.enabled).toBe(false);
  } finally {
    await state.close();
  }
});
