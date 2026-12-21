import { describe, expect } from "bun:test";
import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { folderProjectInput } from "../../../test-utils/folder-project-input";
import { testWithProjectFixture } from "../../../test-utils/test-project-home";
import { testHarnessId } from "../../harnesses/test-harness-registry";

const testCase = testWithProjectFixture(async (handle, tempRoot, storageRoot) => {
  const { app } = handle;
  const writeExtension = (name: string) => {
    const extensionRoot = join(tempRoot, "extensions", name);
    mkdirSync(extensionRoot, { recursive: true });
    writeFileSync(
      join(extensionRoot, "package.json"),
      JSON.stringify({
        name,
        version: "1.0.0",
        displayName: name,
        publisher: "pstdio",
        main: "./extension.ts",
        engines: { pstdio: `^${handle.deps.extensionApiMode.apiVersion}` },
      }),
    );
    writeFileSync(
      join(extensionRoot, "extension.ts"),
      `export default {
      commands: [
        {
          id: "read-upload",
          ref: { kind: "command", id: "read-upload" },
          title: "Read upload",
          params: { files: { type: "files", required: true } },
          run: async (ctx, commandParams) => {
            const bytes = await ctx.storage.files.getBytes(commandParams.files[0]);
            return { text: new TextDecoder().decode(bytes) };
          },
        },
      ],
    };`,
    );
    return extensionRoot;
  };

  const createJson = async (path: string, body: unknown) => {
    const response = await app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return response.json();
  };

  const enableExtension = async (name: string) => {
    const sourcePath = writeExtension(name);
    const response = await app.request(`/v1/projects/${projectId}/extensions/installed/${name}/enable`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        displayName: name,
        extensionId: `pstdio.${name}`,
        manifest: { id: `pstdio.${name}`, name },
        name,
        sourceHash: null,
        sourceKind: "local_path",
        sourcePath,
        sourceRef: null,
        version: null,
      }),
    });
    expect(response.status).toBe(200);
    return ((await response.json()) as { instanceId: string }).instanceId;
  };

  const uploadFile = (instanceId: string) =>
    app.request(`/v1/projects/${projectId}/extensions/${instanceId}/files?scope_type=resource&scope_id=ticket-1`, {
      method: "POST",
      headers: {
        "content-type": "text/plain",
        "x-file-name": "notes.txt",
      },
      body: "hello attachment",
    });

  const uploadCommandFile = (targetProjectId: string, commandId: string, body: BodyInit = "hello command upload") =>
    app.request(`/v1/projects/${targetProjectId}/extensions/commands/${commandId}/files`, {
      method: "POST",
      headers: {
        "content-type": "text/csv",
        "x-file-name": encodeURIComponent("data.csv"),
      },
      body,
    });

  const project = await createJson(
    "/v1/projects",
    folderProjectInput({ name: "Files Project", agents: [testHarnessId("opencode")] }),
  );
  const projectId = project.id;
  const labInstanceId = await enableExtension("lab");
  const otherInstanceId = await enableExtension("other");
  const segment = (value: string) => Buffer.from(value).toString("base64url");
  const localFile =
    handle.deps.extensionApiMode.storage === "records"
      ? (id: string) => join(storageRoot, "files", segment(projectId), segment(id))
      : undefined;
  const version = (owner: string, hash: string) =>
    join(storageRoot, "asset-bytes", segment(projectId), segment(owner), "versions", segment(hash));
  return {
    projectId,
    enableExtension,
    uploadCommandFile,
    createJson,
    app,
    labInstanceId,
    uploadFile,
    otherInstanceId,
    localFile,
    version,
  };
});
describe("extension file endpoints", () => {
  testCase(
    "uploads a command file to its enabled extension owner and exposes its bytes to the command",
    async ({ projectId, uploadCommandFile, createJson }) => {
      const uploadResponse = await uploadCommandFile(projectId, "pstdio.lab.command.read-upload");

      expect(uploadResponse.status).toBe(201);
      const uploaded = (await uploadResponse.json()) as {
        id: string;
        mimeType: string;
        name: string;
        size: number;
        url: string;
      };
      expect(uploaded).toMatchObject({
        mimeType: "text/csv",
        name: "data.csv",
        size: Buffer.byteLength("hello command upload"),
      });
      expect(uploaded.url).toContain(`/extensions/pstdio.lab/files/${uploaded.id}/content`);

      const executed = (await createJson(
        `/v1/projects/${projectId}/extensions/commands/pstdio.lab.command.read-upload/execute`,
        {
          params: { files: [uploaded.id] },
        },
      )) as { outcome: { ok: boolean; status: string; value: { text: string } } };
      expect(executed.outcome).toEqual({ ok: true, status: "success", value: { text: "hello command upload" } });
    },
  );

  testCase("rejects command uploads for unknown commands", async ({ projectId, uploadCommandFile }) => {
    const response = await uploadCommandFile(projectId, "lab.unknown");

    expect(response.status).toBe(404);
  });

  testCase(
    "rejects command uploads after the owning extension is disabled",
    async ({ app, projectId, labInstanceId, uploadCommandFile }) => {
      const disabled = await app.request(`/v1/projects/${projectId}/extensions/${labInstanceId}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ enabled: false }),
      });
      expect(disabled.status).toBe(200);

      const response = await uploadCommandFile(projectId, "pstdio.lab.command.read-upload");

      expect(response.status).toBe(404);
    },
  );

  testCase("does not resolve a command from another project", async ({ uploadCommandFile, createJson }) => {
    const project = await createJson(
      "/v1/projects",
      folderProjectInput({
        name: "Foreign Files Project",
        agents: [testHarnessId("opencode")],
      }),
    );

    const response = await uploadCommandFile(project.id, "pstdio.lab.command.read-upload");

    expect(response.status).toBe(404);
  });

  testCase(
    "uploads a large command attachment with the existing blob API",
    async ({ projectId, uploadCommandFile }) => {
      const response = await uploadCommandFile(
        projectId,
        "pstdio.lab.command.read-upload",
        new Blob([new Uint8Array(26 * 1024 * 1024)]).stream(),
      );

      expect(response.status).toBe(201);
      expect(await response.json()).toMatchObject({ size: 26 * 1024 * 1024 });
    },
  );

  testCase(
    "uploads, lists, and downloads files owned by an extension scope",
    async ({ app, projectId, labInstanceId, uploadFile }) => {
      const uploadResponse = await uploadFile(labInstanceId);

      expect(uploadResponse.status).toBe(201);
      const uploaded = (await uploadResponse.json()) as { id: string; name: string; size: number; url: string };
      expect(uploaded).toMatchObject({
        name: "notes.txt",
        size: Buffer.byteLength("hello attachment"),
      });
      expect(uploaded.url).toContain(`/v1/projects/${projectId}/extensions/pstdio.lab/files/${uploaded.id}/content`);

      const listResponse = await app.request(
        `/v1/projects/${projectId}/extensions/${labInstanceId}/files?scope_type=resource&scope_id=ticket-1`,
      );
      expect(listResponse.status).toBe(200);
      const listed = (await listResponse.json()) as { files: Array<{ id: string }> };
      expect(listed.files.map((file) => file.id)).toEqual([uploaded.id]);

      const contentResponse = await app.request(uploaded.url);
      expect(contentResponse.status).toBe(200);
      expect(await contentResponse.text()).toBe("hello attachment");
    },
  );

  testCase(
    "rejects access from another extension instance",
    async ({ app, projectId, labInstanceId, otherInstanceId, uploadFile }) => {
      const uploadResponse = await uploadFile(labInstanceId);
      const uploaded = (await uploadResponse.json()) as { id: string };

      const contentResponse = await app.request(
        `/v1/projects/${projectId}/extensions/${otherInstanceId}/files/${uploaded.id}/content`,
      );
      expect(contentResponse.status).toBe(404);
    },
  );

  testCase(
    "downloads saved Sessions attachments independently of the old owner name",
    async ({ app, localFile, version, uploadFile, enableExtension }) => {
      const instance = await enableExtension("session-browser");
      const upload = await uploadFile(instance);
      expect(upload.status).toBe(201);
      const uploaded = (await upload.json()) as { id: string; hash: string; url: string };
      // Legacy blobs can retain the historical owner on disk. SQLite local
      // files use a stable path keyed only by the project and file IDs.
      if (localFile) {
        expect(await Bun.file(localFile(uploaded.id)).text()).toBe("hello attachment");
      } else {
        const historical = version("pstdio.pstdio-session-browser", uploaded.hash);
        mkdirSync(dirname(historical), { recursive: true });
        renameSync(version("pstdio.session-browser", uploaded.hash), historical);
      }
      const content = await app.request(uploaded.url);
      expect(content.status).toBe(200);
      expect(await content.text()).toBe("hello attachment");
    },
  );

  testCase("rejects uploads for unknown extension instances", async ({ uploadFile }) => {
    const response = await uploadFile("00000000-0000-0000-0000-000000000000");

    expect(response.status).toBe(404);
  });

  testCase(
    "deletes an extension file with its ownership and bytes",
    async ({ app, projectId, labInstanceId, uploadFile }) => {
      const uploadResponse = await uploadFile(labInstanceId);
      const uploaded = (await uploadResponse.json()) as { id: string; url: string };
      const fileUrl = `/v1/projects/${projectId}/extensions/${labInstanceId}/files/${uploaded.id}`;

      const deleteResponse = await app.request(fileUrl, { method: "DELETE" });
      expect(deleteResponse.status).toBe(204);

      const listResponse = await app.request(
        `/v1/projects/${projectId}/extensions/${labInstanceId}/files?scope_type=resource&scope_id=ticket-1`,
      );
      expect(((await listResponse.json()) as { files: unknown[] }).files).toEqual([]);

      const contentResponse = await app.request(uploaded.url);
      expect(contentResponse.status).toBe(404);

      const repeatedDeleteResponse = await app.request(fileUrl, { method: "DELETE" });
      expect(repeatedDeleteResponse.status).toBe(404);
    },
  );

  testCase("decodes percent-encoded upload file names", async ({ app, projectId, labInstanceId }) => {
    const fileName = "メモ-😀.txt";
    const response = await app.request(`/v1/projects/${projectId}/extensions/${labInstanceId}/files`, {
      method: "POST",
      headers: {
        "content-type": "text/plain",
        "x-file-name": encodeURIComponent(fileName),
      },
      body: "named attachment",
    });

    expect(response.status).toBe(201);
    const uploaded = (await response.json()) as { name: string };
    expect(uploaded.name).toBe(fileName);
  });

  testCase("returns 304 when the request etag matches the file hash", async ({ app, labInstanceId, uploadFile }) => {
    const uploadResponse = await uploadFile(labInstanceId);
    const uploaded = (await uploadResponse.json()) as { hash: string; url: string };

    const contentResponse = await app.request(uploaded.url, {
      headers: { "if-none-match": uploaded.hash },
    });

    expect(contentResponse.status).toBe(304);
    expect(contentResponse.headers.get("cache-control")).toBe("private, no-cache");
    expect(await contentResponse.text()).toBe("");
  });

  testCase(
    "returns 404 when file bytes are missing from storage",
    async ({ app, localFile, version, labInstanceId, uploadFile }) => {
      const uploadResponse = await uploadFile(labInstanceId);
      const uploaded = (await uploadResponse.json()) as { id: string; hash: string; url: string };
      rmSync(localFile ? localFile(uploaded.id) : version("pstdio.lab", uploaded.hash));

      const contentResponse = await app.request(uploaded.url);

      expect(contentResponse.status).toBe(404);
    },
  );
});
