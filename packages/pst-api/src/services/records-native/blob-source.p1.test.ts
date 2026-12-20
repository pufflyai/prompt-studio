import { expect, spyOn, test } from "bun:test";
import { defineTextSource } from "@pstdio/sdk/extensions";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { createSqliteProjectsAppService } from "pst-db/sqlite";
import { createFilesStorageService } from "pst-storage";
import { createTextReplica } from "pst-sync/text";
import { createAppRecordsBindings } from "../../app-records-bindings";
import { recordRuntimeFixture } from "../../features/extensions/project-runtime-record-models.fixture";
import { createWorkspaceContextFixture } from "../../features/extensions/workspace-context.test-fixture";
import { EventBus } from "../../features/sync/event-bus";
import { createFileService } from "../file-service";
import { resolveNativeTextAccess } from "../native-documents/source-access";
import { createProjectWork } from "../project-work";
import { createRecordsNativeDocuments } from "./documents";
import { createNativeFieldSessions } from "./field-sessions";
import { issuerFixture } from "./issuer.fixture";

test("a native attachment editor persists verified bytes and protects concurrent file changes", async () => {
  const f = await recordRuntimeFixture();
  const host = await createWorkspaceContextFixture({ publisher: "pstdio", name: "planner" });
  const platform = await issuerFixture();
  const projectWork = createProjectWork();
  const fields = createNativeFieldSessions({
    manager: f,
    storageRoot: platform.root,
    provider: platform.provider,
    env: {},
  });
  const documents = createRecordsNativeDocuments({
    fields,
    records: f.records,
    catalog: f.catalog,
    projectWork,
    deviceId: "local",
    presenceIdentity: async () => ({ label: "Test", deviceName: "Local" }),
    access: (input) => resolveNativeTextAccess(host.deps, input),
  });
  const files = f.extensionFiles(
    createFileService({
      filesDBService: f.filesDBService,
      filesStorageService: createFilesStorageService(f.storageRoot),
      eventBus: new EventBus(),
    }),
    async () => {},
  );
  try {
    const owner = { project_id: "p", extension_instance_id: f.owner.ownerId };
    const initial = "é".repeat(540000);
    const upload = await files.upload({
      ...owner,
      scope_type: "resource",
      scope_id: "ticket",
      file_name: "note.md",
      data: Buffer.from(initial),
    });
    const file = { ...owner, file_id: upload!.id };
    const read = async () => new Response(await files.read((await files.getOwnedFile(file))!)).text();
    let partial = false;
    f.source.definition.storage = { kinds: { document: { text: ["/text"] } } };
    f.source.definition.textSources = [
      defineTextSource({
        id: "attachment",
        params: {},
        async resolve() {
          return {
            source: { kind: "blob", id: file.file_id, identity: "ticket-note" },
            content: partial ? "partial" : await read(),
            editable: true,
          };
        },
        project() {
          throw new Error("The file owner projects the bytes");
        },
      }),
    ];
    await f.catalog.get("p");
    const projects = createSqliteProjectsAppService(f.connection.db);
    Object.assign(host.deps, createAppRecordsBindings(f), {
      extensionFileService: files,
      recordProjections: f.recordProjections,
      extensionApiMode: recordsExtensionApi,
      extensionRuntimeCatalog: f.catalog,
      extensionStorageService: undefined,
      projectService: { ...host.deps.projectService, get: projects.get },
      workspaceService: { ...host.deps.workspaceService, getDefault: async () => null },
    });
    const target = {
      projectId: "p",
      extensionId: f.owner.ownerId,
      textDocument: { sourceId: "attachment", params: {} },
    };
    partial = true;
    await expect(documents.open(target)).rejects.toThrow("complete source bytes");
    partial = false;
    const opened = await documents.open(target);
    const address = { projectId: "p", roomId: opened.roomId, documentKey: opened.documentKey };
    const replica = createTextReplica({ ...opened, sourceState: undefined });
    try {
      replica.text.insert(0, "Hello ");
      await documents.submit({ ...address, update: replica.capture().update! });
      await documents.flush(address);
      expect((await read()) === `Hello ${initial}`).toBe(true);
      await documents.close(address);
      const again = await documents.open(target);
      expect(again.content.content === `Hello ${initial}`).toBe(true);
      expect(again.generation).toBe(opened.generation);
      const next = { ...address, roomId: again.roomId };
      await files.update({ ...file, file_name: "renamed.md", data: Buffer.from("external") });
      await documents.flush(next);
      expect(await read()).toBe("external");
      await documents.close(next);
      expect((await documents.open(target)).content.content).toBe("external");
      const records = f.records.forOwner(f.owner);
      const id = `document:${opened.documentKey}`;
      const edit = async (text: string) =>
        records.commit({
          operationId: records.ids.create(),
          edits: [{ id, kind: "document", replace: { text, blobId: file.file_id } }],
        });
      await edit("from another device");
      const finish = spyOn(f.recordProjections, "complete").mockRejectedValueOnce(new Error("lost checkpoint"));
      try {
        await expect(documents.open(target)).rejects.toThrow("lost checkpoint");
        expect(await read()).toBe("from another device");
      } finally {
        finish.mockRestore();
      }
      const recovered = await documents.open(target);
      expect(recovered.content.content).toBe("from another device");
      await documents.close({ ...address, roomId: recovered.roomId });
      await edit("remote");
      await files.update({ ...file, file_name: "renamed.md", data: Buffer.from("local") });
      await expect(documents.open(target)).rejects.toThrow("both changed");
      expect(await read()).toBe("local");
      expect((await records.get(id))?.value.text).toBe("remote");
      await files.remove(file);
      await expect(documents.open(target)).rejects.toThrow();
    } finally {
      replica.dispose();
    }
  } finally {
    await documents.dispose();
    await fields.close();
    await platform.close();
    await host.cleanup();
    await f.close();
  }
}, 20000);
