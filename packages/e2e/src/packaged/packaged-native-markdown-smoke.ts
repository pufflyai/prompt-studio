import { expect } from "bun:test";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect as expectEventually } from "@playwright/test";
import { createClient } from "@pstdio/sdk/client";
import { createTextEditingClient } from "@pstdio/sdk/extensions";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { createTextReplica } from "pst-sync/text";
import { recordTextRoot } from "pst-sync-contracts";
import * as Y from "yjs";

export const writeNativeMarkdownExtension = (root: string) => {
  const source = join(root, "extension-sources", "native-markdown");
  mkdirSync(source, { recursive: true });
  writeFileSync(
    join(source, "package.json"),
    JSON.stringify({
      publisher: "test",
      name: "native-markdown",
      version: "1.0.0",
      main: "./extension.ts",
      engines: { pstdio: `^${recordsExtensionApi.apiVersion}` },
    }),
  );
  writeFileSync(
    join(source, "extension.ts"),
    `export default {
    textSources: [{ id: "body", ref: { kind: "text-source", id: "body" }, params: {},
      resolve: async ctx => ({ content: await ctx.workspaceFiles.readText("native-shared.md"), source: {kind: "workspace", path: "native-shared.md"}, editable: true }),
      project: async (ctx, input) => {
        if (await ctx.extensionFiles.exists("race")) {
          await ctx.extensionFiles.writeText("race-entered", "ready");
          while (!(await ctx.extensionFiles.exists("race-release"))) await Bun.sleep(10);
        }
        await ctx.workspaceFiles.writeText("native-shared.md", input.content);
        await ctx.extensionFiles.writeText("saved.txt", input.content);
      },
    }],
    views: [{ id: "document", ref: { kind: "view", id: "document" }, title: "Document", body: {
      kind: "file",
      load: async () => ({ fileName: "native-shared.md", textDocument: { sourceId: "body", params: {} } }),
    }}],
  };`,
  );
  return source;
};

export const expectPackagedNativeMarkdown = async (input: {
  baseUrl: string;
  projectId: string;
  projectFolder: string;
  headers: Record<string, string>;
}) => {
  const token = (input.headers.authorization ?? input.headers.Authorization)?.replace(/^Bearer\s+/i, "");
  const streams: string[] = [];
  const client = createClient({
    baseUrl: input.baseUrl,
    token,
    fetch: (async (url, init) => {
      const response = await fetch(url, init);
      if (response.headers.get("content-type")?.includes("text/event-stream"))
        streams.push(new URL(String(url)).pathname);
      return response;
    }) as typeof fetch,
  });
  const path = join(input.projectFolder, "native-shared.md");
  const frontmatter = "---\r\ncustom: keep  \r\n---\r\n\r\n";
  writeFileSync(path, `${frontmatter}Initial source`);
  const target = { fileRendererId: "test.native-markdown.view.document", resource: undefined };
  const first = await client.nativeDocuments.open({ projectId: input.projectId, target });
  const second = await client.nativeDocuments.open({ projectId: input.projectId, target });
  try {
    expect(first.documentKey).toBe(second.documentKey);
    expect(first.state.length).toBeGreaterThan(2);
    const expected = `${frontmatter}Outside edit`;
    writeFileSync(path, expected);
    const address = { projectId: input.projectId, documentKey: first.documentKey, roomId: first.roomId };
    await expectEventually
      .poll(async () => {
        const document = new Y.Doc();
        try {
          Y.applyUpdate(document, (await client.nativeDocuments.snapshot(address)).state);
          return document.getText(recordTextRoot(document.share)).toString();
        } finally {
          document.destroy();
        }
      })
      .toBe(expected);
    const snapshot = await client.nativeDocuments.snapshot(address);
    const peer = await client.nativeDocuments.snapshot({ ...address, roomId: second.roomId });
    expect(snapshot.state).toEqual(peer.state);
    expect(readFileSync(path, "utf8")).toBe(expected);
    await expectEventually
      .poll(() => {
        const saved = join(input.projectFolder, ".pstdio/extension-storage/test.native-markdown/saved.txt");
        return existsSync(saved) ? readFileSync(saved, "utf8") : null;
      })
      .toBe(expected);
    const directory = join(input.projectFolder, ".pstdio/extension-storage/test.native-markdown");
    const author = createTextReplica(snapshot);
    try {
      author.text.insert(frontmatter.length, "LOCAL ");
      const frame = author.capture();
      writeFileSync(join(directory, "race"), "pause");
      const saving = client.nativeDocuments.submit({ ...address, update: frame.update! });
      while (!existsSync(join(directory, "race-entered"))) await Bun.sleep(10);
      const accepted = await saving;
      author.acknowledge(frame.count, accepted);
      expect(author.text.toString()).toBe(`${frontmatter}LOCAL Outside edit`);
      const peer = new Y.Doc();
      try {
        Y.applyUpdate(peer, (await client.nativeDocuments.snapshot({ ...address, roomId: second.roomId })).state);
        expect(peer.getText(recordTextRoot(peer.share)).toString()).toBe(`${frontmatter}LOCAL Outside edit`);
      } finally {
        peer.destroy();
      }
      expect(readFileSync(path, "utf8")).toBe(expected);
      writeFileSync(path, `${expected} OUTSIDE`);
      writeFileSync(join(directory, "race-release"), "continue");
      expect(readFileSync(path, "utf8")).toBe(`${expected} OUTSIDE`);
      rmSync(join(directory, "race"));
      await expectEventually
        .poll(async () => {
          await client.nativeDocuments.snapshot(address);
          return readFileSync(path, "utf8");
        })
        .toBe(`${frontmatter}LOCAL Outside edit OUTSIDE`);
    } finally {
      author.dispose();
      writeFileSync(join(directory, "race-release"), "continue");
    }
  } finally {
    await client.nativeDocuments.close({
      projectId: input.projectId,
      documentKey: first.documentKey,
      roomId: first.roomId,
    });
    await client.nativeDocuments.close({
      projectId: input.projectId,
      documentKey: second.documentKey,
      roomId: second.roomId,
    });
  }
  const observed = await client.nativeDocuments.open({ projectId: input.projectId, target });
  const observation = new AbortController();
  let observedText = "";
  const watching = client.nativeDocuments.watch({
    projectId: input.projectId,
    ...observed,
    signal: observation.signal,
    onSnapshot(snapshot) {
      const document = new Y.Doc();
      try {
        Y.applyUpdate(document, snapshot.state);
        observedText = document.getText(recordTextRoot(document.share)).toString();
      } finally {
        document.destroy();
      }
    },
  });
  const connection = await client.textEditing.connect({ projectId: input.projectId, scope: { kind: "agent", target } });
  const guest = connection.guest();
  const editing = createTextEditingClient(guest.host);
  const grant = await editing.current();
  const session = await editing.open({ grant: grant! });
  try {
    expect(session.getSnapshot().text.doc).toBeInstanceOf(Y.Doc);
    session.transact((text) => text.insert(frontmatter.length, "PUBLIC "));
    await session.flush();
    await session.project();
    expect(session.getSnapshot().text.toString()).toBe(`${frontmatter}PUBLIC LOCAL Outside edit OUTSIDE`);
    expect(readFileSync(path, "utf8")).toBe(session.getSnapshot().text.toString());
    await expectEventually.poll(() => observedText).toBe(session.getSnapshot().text.toString());
    expect(streams).toEqual(["/v1/session-stream"]);
    observation.abort();
    await watching;
    session.transact((text) => text.insert(frontmatter.length, "AFTER CANCEL "));
    await session.flush();
    await session.project();
    expect(readFileSync(path, "utf8")).toBe(session.getSnapshot().text.toString());
    expect(streams).toEqual(["/v1/session-stream"]);
  } finally {
    observation.abort();
    await watching;
    await client.nativeDocuments.close({ projectId: input.projectId, ...observed });
    await session.close();
    await guest.close();
  }
};
