import { expect, test } from "bun:test";
import { OpenAPIHono } from "@hono/zod-openapi";
import { createTextEditingClient, defineTextSource, type GuestHost } from "@pstdio/sdk/extensions";
import { nativeDocumentJoinedSchema, nativeDocumentSnapshotSchema } from "pst-api-contracts";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import type { TextEditingRequest } from "pst-api-contracts/extension-kernel";
import { createSqliteProjectsAppService } from "pst-db/sqlite";
import { createTextReplica } from "pst-sync/text";
import { nativeWriterId } from "pstdio-records";
import { createAppRecordsBindings } from "../../app-records-bindings";
import { recordRuntimeFixture } from "../../features/extensions/project-runtime-record-models.fixture";
import { createWorkspaceContextFixture } from "../../features/extensions/workspace-context.test-fixture";
import { createNativeDocumentRoutes } from "../../features/native-documents/routes";
import { resolveNativeTextAccess } from "../native-documents/source-access";
import { createProjectWork } from "../project-work";
import { createTextEditingService } from "../text-editing/service";
import { createRecordsNativeDocuments } from "./documents";
import { nativeFrame } from "./engine.fixture";
import { createNativeFieldSessions } from "./field-sessions";
import { issuerFixture } from "./issuer.fixture";

test("the native HTTP room saves to a declared SQLite field and rechecks access before each edit", async () => {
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
  const text = createTextEditingService({
    catalog: f.catalog,
    documents,
    access: (input) => resolveNativeTextAccess(host.deps, input),
  });
  let editable = true;
  try {
    f.source.definition.storage = { kinds: { task: { text: ["/body"] } } };
    f.source.definition.textSources = [
      defineTextSource({
        id: "body",
        params: {},
        async resolve(ctx) {
          const task = await ctx.storage.records.get("one");
          return {
            source: { kind: "record", recordId: "one", field: "/body" },
            content: String(task?.value.body),
            editable,
          };
        },
        project() {
          throw new Error("The field is already durable");
        },
      }),
    ];
    await f.catalog.get("p");
    const records = f.records.forOwner(f.owner);
    await records.commit({ operationId: "seed", edits: [{ id: "one", kind: "task", replace: { body: "abc" } }] });
    const projects = createSqliteProjectsAppService(f.connection.db);
    Object.assign(host.deps, createAppRecordsBindings(f), {
      extensionApiMode: recordsExtensionApi,
      extensionRuntimeCatalog: f.catalog,
      extensionStorageService: undefined,
      projectService: { ...host.deps.projectService, get: projects.get },
      workspaceService: { ...host.deps.workspaceService, getDefault: async () => null },
    });
    const app = new OpenAPIHono().route("/v1", createNativeDocumentRoutes(documents));
    const post = (body: unknown, suffix = "") =>
      app.request(`/v1/projects/p/native-documents${suffix}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    const target = { extensionId: f.owner.ownerId, textDocument: { sourceId: "body", params: {} } };
    const response = await post(target);
    const wire = await response.json();
    expect(wire).toMatchObject({ content: { content: "abc", editable: true } });
    const joined = nativeDocumentJoinedSchema.parse(wire);
    const replica = createTextReplica({
      ...joined,
      state: Buffer.from(joined.state, "base64"),
      sourceState: undefined,
    });
    const address = { projectId: "p", roomId: joined.roomId, documentKey: joined.documentKey };
    const changed = Promise.withResolvers<void>();
    const stop = await documents.watch(address, changed.resolve, undefined);
    const save = (update: Uint8Array) =>
      post({ roomId: joined.roomId, update: Buffer.from(update).toString("base64") }, `/${joined.documentKey}/updates`);
    replica.text.insert(3, "!");
    const first = replica.capture();
    const ack = nativeDocumentSnapshotSchema.parse(await (await save(first.update!)).json());
    replica.acknowledge(first.count, { ...ack, state: Buffer.from(ack.state, "base64"), sourceState: undefined });
    await changed.promise;
    expect((await records.get("one"))?.value.body).toBe("abc!");
    stop();
    const connection = { projectId: "p", ...(await text.connect("p", { kind: "agent", target })) };
    const memberId = crypto.randomUUID();
    await text.request(connection, { operation: "register", memberId });
    const grant = (await text.request(connection, { operation: "current" }))!;
    const opened = await text.request(connection, { operation: "open", input: { grant }, memberId });
    const snapshot = opened.snapshot;
    expect(snapshot.recordEditor).toBeDefined();
    const peer = createTextReplica({
      ...snapshot,
      state: Buffer.from(snapshot.state, "base64"),
      sourceState: undefined,
    });
    peer.text.insert(0, "peer ");
    const update = Buffer.from(peer.capture().update!).toString("base64");
    const saved = await text.request(connection, { operation: "submit", sequence: 1, update, handle: opened.handle });
    const recovered = await text.request(connection, {
      operation: "open",
      input: { grant },
      memberId,
      sourceIdentity: opened.sourceIdentity,
      generation: snapshot.generation,
      recordResume: peer.resume(),
      sourceState: snapshot.state,
      pendingUpdate: update,
    });
    expect(recovered.snapshot.recordEditor).toEqual(saved.recordEditor);
    expect((await records.get("one"))?.value.body).toBe("peer abc!");
    const parent = snapshot.recordEditor!;
    expect(parent.exposure).toBeDefined();
    const draftId = crypto.randomUUID();
    const draftWriter = nativeWriterId(parent.family, draftId);
    const draft = {
      operation: "open" as const,
      input: { grant },
      memberId: draftId,
      generation: snapshot.generation,
      sourceIdentity: opened.sourceIdentity,
      recordResume: parent.resume,
      sourceState: saved.state,
      recordDraft: { exposure: parent.exposure, pendingBatches: 1 },
      pendingUpdate: nativeFrame(saved.state, draftWriter, (value) => value.insert(5, "draft ")),
    };
    await text.request(connection, { operation: "register", memberId: draftId });
    await expect(
      text.request(connection, {
        ...draft,
        recordDraft: { ...draft.recordDraft, exposure: { ...parent.exposure, body: "replaced" } },
      }),
    ).rejects.toMatchObject({ code: "missing_history" });
    await expect(text.request(connection, { ...draft, sourceState: snapshot.state })).rejects.toThrow();
    const child = await text.request(connection, draft);
    expect(child.snapshot.recordEditor?.writerId).toBe(draftWriter);
    expect((await records.get("one"))?.value.body).toBe("peer draft abc!");
    await text.request(connection, { operation: "close", handle: child.handle });
    const client = createTextEditingClient({
      onEvent: () => () => {},
      call: (_name: string, request: TextEditingRequest) => text.request(connection, request),
    } as GuestHost);
    const session = await client.open({ grant });
    session.transact((value) => value.insert(0, "A"));
    const tentative = session.createDraft();
    tentative.text.insert(0, "B");
    session.transact((value) => value.insert(value.length, "C"));
    await tentative.commit();
    await session.flush();
    expect(session.getSnapshot().text.toString()).toBe("BApeer draft abc!C");
    await session.close();
    await text.disconnect(connection);
    peer.dispose();
    editable = false;
    replica.text.insert(4, "?");
    const pending = replica.capture();
    expect((await save(pending.update!)).status).toBe(403);
    expect((await records.get("one"))?.value.body).toBe("BApeer draft abc!C");
    projectWork.freeze("p");
    await expect(documents.snapshot(address)).rejects.toThrow();
    await documents.withdrawProject("p");
    projectWork.release("p");
    await expect(documents.snapshot(address)).rejects.toThrow();
    replica.dispose();
  } finally {
    await text.dispose();
    await documents.dispose();
    await fields.close();
    await platform.close();
    await host.cleanup();
    await f.close();
  }
});
