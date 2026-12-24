import { expect, test } from "bun:test";
import { defineTextSource } from "@pstdio/sdk/extensions";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { createSqliteProjectsAppService } from "pst-db/sqlite";
import { createAppRecordsBindings } from "../../app-records-bindings";
import { createArtifactsApi } from "../../features/extensions/command-environment/artifacts";
import { recordRuntimeFixture } from "../../features/extensions/project-runtime-record-models.fixture";
import { createWorkspaceContextFixture } from "../../features/extensions/workspace-context.test-fixture";
import { resolveNativeTextAccess } from "../native-documents/source-access";
import { createRecordAssetTransferService } from "../record-storage/asset-service";
import { artifactDocumentKind } from "../shared-files/artifact-storage";

test("a peer edit during a mounted text read refreshes the observation without admitting partial content", async () => {
  const f = await recordRuntimeFixture();
  const host = await createWorkspaceContextFixture({ publisher: "pstdio", name: "planner" });
  try {
    let read: () => Promise<string>;
    let partial = false;
    let reads = 0;
    const observed = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    f.source.definition.artifactMounts = [
      { id: "docs", ref: { kind: "artifact-mount", id: "docs" }, path: "docs", label: "Documents" },
    ];
    f.source.definition.textSources = [
      defineTextSource({
        id: "body",
        params: {},
        async resolve() {
          const content = await read();
          if (++reads === 2) {
            observed.resolve();
            await resume.promise;
          }
          return {
            source: { kind: "artifact", mount: "docs", path: "one", identity: "one" },
            content: partial ? "partial" : content,
            editable: true,
          };
        },
        project() {
          throw new Error("Observation must never write the source");
        },
      }),
    ];
    const snapshot = await f.catalog.get("p");
    const api = createArtifactsApi(
      async () => f.source.packagePath,
      {
        projectId: "p",
        extensionId: f.owner.ownerId,
        name: "planner",
        artifactMounts: snapshot.runtime.artifactMounts,
        onWrite: () => {},
      },
      {
        extensionApiMode: recordsExtensionApi,
        recordsService: f.records,
        recordProjections: f.recordProjections,
        assetTransferService: {
          ...createRecordAssetTransferService({ records: f.records, storageRoot: f.storageRoot }),
          ...f.extensionAssets,
        },
      },
    );
    const mount = api.mount("docs");
    await mount.writeText("one", "first");
    read = () => mount.readText("one");
    const projects = createSqliteProjectsAppService(f.connection.db);
    Object.assign(host.deps, createAppRecordsBindings(f), {
      extensionApiMode: recordsExtensionApi,
      extensionRuntimeCatalog: f.catalog,
      extensionStorageService: undefined,
      projectService: { ...host.deps.projectService, get: projects.get },
      workspaceService: { ...host.deps.workspaceService, getDefault: async () => null },
    });
    const target = { projectId: "p", extensionId: f.owner.ownerId, textDocument: { sourceId: "body", params: {} } };
    const initial = await resolveNativeTextAccess(host.deps, target);
    const records = f.records.forOwner(f.owner);
    const row = (await records.query({ kind: artifactDocumentKind, limit: 1 })).rows[0]!;
    const pending = resolveNativeTextAccess(host.deps, target);
    await Promise.race([observed.promise, pending]);
    try {
      await records.commit({
        operationId: records.ids.create(),
        edits: [{ id: row.id, kind: artifactDocumentKind, replace: { ...row.value, text: "merged" } }],
      });
    } finally {
      resume.resolve();
    }
    const refreshed = await pending;
    expect(refreshed.generation).toBe(initial.generation);
    expect(refreshed.content.content).toBe("merged");
    expect(reads).toBe(3);
    partial = true;
    await expect(resolveNativeTextAccess(host.deps, target)).rejects.toThrow("complete source bytes");
    expect(reads).toBe(4);
  } finally {
    await host.cleanup();
    await f.close();
  }
});
