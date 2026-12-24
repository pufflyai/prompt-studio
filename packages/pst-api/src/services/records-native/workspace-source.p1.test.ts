import { expect, spyOn } from "bun:test";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createTextReplica } from "pst-sync/text";
import { createTestExtensionSource } from "../../features/extensions/test-utils/create-test-extension-source";
import { testSqliteProjectHome } from "../../test-utils/test-project-home";
import type { EndpointApp } from "../../test-utils/test-with-app";

const setup = async (host: EndpointApp, root: string, initial: string, destination = "notes.md") => {
  await host.startupSettled;
  const folder = join(root, "project");
  await mkdir(folder);
  const path = join(folder, "notes.md");
  await writeFile(path, initial);
  const response = await host.app.request("/v1/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      name: "Writing",
      initial_workspace: { provider_id: "pstdio.root", params: { path: folder } },
    }),
  });
  expect(response.status).toBe(201);
  const { id: projectId } = await response.json();
  const sourcePath = createTestExtensionSource({
    root,
    installName: "writing",
    name: "writing",
    displayName: "Writing",
    extensionApiMode: host.deps.extensionApiMode,
  });
  await writeFile(
    join(sourcePath, "extension.ts"),
    `export default { textSources:[{
    id:"body",ref:{kind:"text-source",id:"body"},params:{},
    resolve:async ctx=>({source:{kind:"workspace",path:"notes.md"},content:await ctx.workspaceFiles.readText("notes.md"),editable:true}),
    project:async (ctx,{content})=>ctx.workspaceFiles.writeText(${JSON.stringify(destination)},content)
  }] };`,
  );
  const enabled = await host.app.request(`/v1/projects/${projectId}/extensions/installed/writing/enable`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      displayName: "Writing",
      extensionId: "test.writing",
      manifest: { id: "test.writing", name: "writing" },
      name: "writing",
      sourceKind: "local_path",
      sourcePath,
      sourceRef: null,
      version: "0.0.0",
    }),
  });
  expect(enabled.status).toBe(200);
  const target = { projectId, extensionId: "test.writing", textDocument: { sourceId: "body", params: {} } };
  return { path, target };
};

testSqliteProjectHome(
  "workspace text survives repeated saves, outside edits and a restart",
  async ({ open, root }) => {
    const initial = `\ufeff${"é".repeat(540000)}\r\n`;
    let host = await open();
    try {
      const { path, target } = await setup(host, root, initial);
      const documents = host.deps.nativeDocuments;
      const opened = await documents.open(target);
      const address = { projectId: target.projectId, roomId: opened.roomId, documentKey: opened.documentKey };
      const replica = createTextReplica({ ...opened, sourceState: undefined });
      try {
        for (const suffix of ["one", "two"]) {
          replica.text.insert(replica.text.length, suffix);
          const frame = replica.capture();
          const saved = await documents.submit({ ...address, update: frame.update! });
          replica.acknowledge(frame.count, { ...saved, sourceState: undefined });
        }
        const observed = await readFile(path, "utf8");
        expect([observed.length, observed.slice(0, 1), observed.slice(-10)]).toEqual([
          initial.length + 6,
          "\ufeff",
          "éé\r\nonetwo",
        ]);
        expect(observed === `${initial}onetwo`).toBe(true);
      } finally {
        replica.dispose();
      }
      await documents.close(address);
      await host.close();
      host = await open();
      await host.startupSettled;
      const restored = await host.deps.nativeDocuments.open(target);
      expect(restored.content.content === `${initial}onetwo`).toBe(true);
      expect(restored.generation).toBe(opened.generation);
      await host.deps.nativeDocuments.close({ ...address, roomId: restored.roomId });
      await writeFile(path, "outside edit");
      const again = await host.deps.nativeDocuments.open(target);
      expect(again.content.content).toBe("outside edit");
      expect(again.generation).toBe(opened.generation);
    } finally {
      await host.close();
    }
  },
  30000,
);

testSqliteProjectHome(
  "workspace projection recovers a lost confirmation and preserves diverging disk and Records edits",
  async ({ open, root }) => {
    const host = await open();
    try {
      const { path, target } = await setup(host, root, "first");
      const docs = host.deps.nativeDocuments;
      const first = await docs.open(target);
      const address = { projectId: target.projectId, roomId: first.roomId };
      await docs.close(address);
      const records = host.deps.recordsService!.forOwner({ projectId: target.projectId, ownerId: target.extensionId });
      const id = `document:${first.documentKey}`;
      const edit = (text: string) =>
        records.commit({
          operationId: records.ids.create(),
          edits: [{ id, kind: "document", replace: { workspaceKey: first.documentKey, text } }],
        });
      await edit("remote");
      const finish = spyOn(host.deps.recordProjections!, "complete").mockRejectedValueOnce(
        new Error("lost checkpoint"),
      );
      try {
        await expect(docs.open(target)).rejects.toThrow("lost checkpoint");
        expect(await readFile(path, "utf8")).toBe("remote");
      } finally {
        finish.mockRestore();
      }
      const recovered = await docs.open(target);
      expect(recovered.content.content).toBe("remote");
      await docs.close({ ...address, roomId: recovered.roomId });
      await edit("new remote");
      await writeFile(path, "local");
      await expect(docs.open(target)).rejects.toThrow("both changed");
      expect(await readFile(path, "utf8")).toBe("local");
      expect((await records.get(id))?.value.text).toBe("new remote");
    } finally {
      await host.close();
    }
  },
);

testSqliteProjectHome(
  "a misdirected workspace projection cannot overwrite a different file",
  async ({ open, root }) => {
    const host = await open();
    try {
      const { path, target } = await setup(host, root, "first", "other.md");
      const other = join(root, "project", "other.md");
      await writeFile(other, "keep");
      const docs = host.deps.nativeDocuments;
      const opened = await docs.open(target);
      const replica = createTextReplica({ ...opened, sourceState: undefined });
      try {
        replica.text.insert(0, "later ");
        await expect(
          docs.submit({ projectId: target.projectId, roomId: opened.roomId, update: replica.capture().update! }),
        ).rejects.toThrow();
        expect(await readFile(other, "utf8")).toBe("keep");
        expect(await readFile(path, "utf8")).toBe("first");
      } finally {
        replica.dispose();
      }
    } finally {
      await host.close();
    }
  },
);

testSqliteProjectHome(
  "a workspace view cannot replace the extension's existing document schema",
  async ({ open, root }) => {
    const host = await open();
    try {
      const { path, target } = await setup(host, root, "first");
      const scope = { projectId: target.projectId, ownerId: target.extensionId };
      const service = host.deps.recordsService!;
      const kinds = { document: { indexes: [{ equality: ["title"] }] } };
      await service.registerKinds({ ...scope, kinds });
      const signature = service.kindSignature(scope, kinds);
      expect(signature).toBeDefined();
      await expect(host.deps.nativeDocuments.open(target)).rejects.toThrow("requires collaborative text");
      expect(service.kindSignature(scope, kinds)).toBe(signature);
      expect(await readFile(path, "utf8")).toBe("first");
    } finally {
      await host.close();
    }
  },
);

testSqliteProjectHome(
  "a stalled workspace projection leaves durable acknowledgements and peer reads available",
  async ({ open, root }) => {
    const host = await open();
    const entered = Promise.withResolvers<void>();
    const resume = Promise.withResolvers<void>();
    try {
      const { path, target } = await setup(host, root, "first");
      const docs = host.deps.nativeDocuments;
      const one = await docs.open(target);
      const two = await docs.open(target);
      const address = { projectId: target.projectId, roomId: one.roomId };
      const author = createTextReplica(one);
      const projections = host.deps.recordProjections!;
      const begin = projections.begin.bind(projections);
      const paused = spyOn(projections, "begin").mockImplementationOnce(async (...args) => {
        entered.resolve();
        await resume.promise;
        return begin(...args);
      });
      try {
        author.text.insert(0, "edit ");
        const frame = author.capture();
        const saved = docs.submit({ ...address, update: frame.update!, acknowledgement: "durable" });
        await entered.promise;
        const check = async () => {
          author.acknowledge(frame.count, await saved);
          const snapshot = await docs.snapshot({ ...address, roomId: two.roomId });
          const reader = createTextReplica(snapshot);
          try {
            expect(reader.text.toString()).toBe("edit first");
          } finally {
            reader.dispose();
          }
        };
        await Promise.race([
          check(),
          Bun.sleep(2000).then(() => {
            throw new Error("Durable text waited for the physical file");
          }),
        ]);
        expect(await readFile(path, "utf8")).toBe("first");
        resume.resolve();
        await docs.flush(address);
        expect(await readFile(path, "utf8")).toBe("edit first");
      } finally {
        resume.resolve();
        paused.mockRestore();
        author.dispose();
      }
    } finally {
      await host.close();
    }
  },
  30_000,
);
