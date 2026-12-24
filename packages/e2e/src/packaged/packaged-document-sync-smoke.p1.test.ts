import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createClient } from "@pstdio/sdk/client";
import { recordsExtensionApi } from "pst-api-contracts/extension-host";
import { createSyncSpace } from "pst-sync/encryption";
import { folderProjectInput } from "../helpers/folder-project";
import { startPackagedServe, stopProcess } from "./packaged-serve-helpers";
import { createPackagedSyncPeer, packagedProjectKey } from "./packaged-sync-relay.fixture";
import { PACKAGED_TEST_TIMEOUT } from "./packaged-test-timeout";

// Highly repetitive strings compress to a tiny inline update. Exercise an actual overflow blob.
const secret = (length: number) =>
  "packaged-secret" +
  randomBytes(Math.ceil(length * 0.75))
    .toString("base64")
    .slice(0, length);
const waitFor = async (condition: () => Promise<boolean> | boolean) => {
  while (!(await condition())) await Bun.sleep(25);
};
test(
  "compiled host uploads encrypted states and blobs and sets aside unreadable updates",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "packaged-document-sync-"));
    const key = join(root, "peer-key.pem");
    const cert = join(root, "peer-cert.pem");
    const certificate = Bun.spawnSync([
      "openssl",
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      key,
      "-out",
      cert,
      "-days",
      "1",
      "-subj",
      "/CN=localhost",
      "-addext",
      "subjectAltName=IP:127.0.0.1,DNS:localhost",
    ]);
    expect(certificate.exitCode).toBe(0);
    const peer = createPackagedSyncPeer({ key: Bun.file(key), cert: Bun.file(cert) });
    const source = join(root, "source");
    await mkdir(source);
    const build = await Bun.build({
      entrypoints: [join(import.meta.dir, "fixtures/grouped-storage-extension.ts")],
      target: "bun",
    });
    if (!build.success) throw new AggregateError(build.logs, "Could not build storage fixture");
    await Bun.write(join(source, "extension.js"), build.outputs[0]!);
    await Bun.write(
      join(source, "package.json"),
      JSON.stringify({
        name: "shared-notes",
        publisher: "example",
        version: "1.0.0",
        type: "module",
        main: "extension.js",
        engines: { pstdio: `^${recordsExtensionApi.apiVersion}` },
      }),
    );
    const env = {
      PSTDIO_DEFAULT_EXTENSIONS: JSON.stringify([{ source, installName: "shared-notes" }]),
      NODE_EXTRA_CA_CERTS: cert,
    };
    let host = await startPackagedServe(root, env);
    try {
      const client = createClient({ baseUrl: host.baseUrl, token: host.descriptor.token });
      const project = await client.projects.create(folderProjectInput({ name: "Encrypted notes" }, root));
      const command = async <T>(id: string, params: unknown = {}) => {
        const response = await fetch(
          `${host.baseUrl}/v1/projects/${project.id}/extensions/commands/example.shared-notes.command.${id}/execute`,
          {
            method: "POST",
            headers: { authorization: `Bearer ${host.descriptor.token}`, "content-type": "application/json" },
            body: JSON.stringify({ params }),
          },
        );
        expect(response.status).toBe(200);
        const body = (await response.json()) as { outcome: { ok: boolean; value: T } };
        expect(body.outcome.ok).toBe(true);
        return body.outcome.value;
      };
      const login = await client.account.login(peer.origin);
      const url = new URL(login.url);
      const callback = new URL(url.searchParams.get("callback")!);
      callback.searchParams.set("state", url.searchParams.get("state")!);
      callback.searchParams.set("code", "one-use");
      expect((await fetch(callback)).status).toBe(200);
      const asset = await command("stage", { operationId: "offline-image", content: "packaged-secret image" });
      await command("commit", {
        group: {
          operationId: "offline-note",
          // Records stay under the 256 KiB record limit; together they are over 1 MB.
          edits: [
            { id: "note", kind: "value", replace: { content: secret(250_000), image: { $asset: asset } } },
            ...[1, 2, 3, 4].map((page) => ({
              kind: "value",
              id: `page-${page}`,
              replace: { content: secret(250_000) },
            })),
          ],
        },
      });
      const syncState = async () => (await client.account.projectSyncStatus(project.id)).state;
      expect(await syncState()).toBe("local");
      await client.account.syncProject(project.id);
      await waitFor(() => peer.states() > 0);
      await waitFor(async () => (await syncState()) === "synced");
      const status = await client.account.projectSyncStatus(project.id);
      expect(status).toMatchObject({ state: "synced", offlineReady: true, pendingItems: 0 });
      expect(status.download).toEqual({ completed: 2, total: 2 });
      const space = await createSyncSpace({ projectId: project.id, spaceOwner: null, keys: [packagedProjectKey] });
      const streamId = await space.documentId("records-v2");
      const stream = peer.document(streamId)!;
      expect(stream.state).toBeDefined();
      const previousState = stream.state!.stateId;
      const previousUpdates = stream.updates.length;
      // The grouped save exceeds both the inline frame limit and the founding state's size.
      // Compaction must charge its blob bytes so the relay does not retain an unbounded tail.
      await command("commit", {
        group: {
          operationId: "online-large-save",
          edits: Array.from({ length: 8 }, (_, index) => ({
            kind: "value",
            id: `online-large-${index}`,
            replace: { content: secret(200_000) },
          })),
        },
      });
      await waitFor(() => stream.updates.length > previousUpdates);
      await waitFor(() => Number(stream.state?.through) === stream.updates.length);
      expect(stream.state!.stateId).not.toBe(previousState);
      const corruptSequence = stream.updates.length + 1;
      peer.corrupt();
      await waitFor(async () => (await syncState()) === "needs-attention");
      // Healthy record uploads continue after an unreadable update.
      const before = stream.updates.length;
      await command("commit", {
        group: {
          operationId: "healthy-after-corrupt",
          edits: [{ id: "note", kind: "value", replace: { content: "healthy after corrupt update" } }],
        },
      });
      await waitFor(() => stream.updates.length > before);
      // Records persists only bad sequence numbers. No plaintext or ciphertext is copied to a side file.
      await stopProcess(host.child);
      const db = new Database(join(root, "sqlite-home", "records", project.id, "project.db"), { readonly: true });
      try {
        const row = db.query("SELECT v FROM meta WHERE k = 'meta'").get() as { v: string };
        expect(JSON.parse(row.v).quarantined).toEqual([corruptSequence]);
        expect(row.v).not.toContain("packaged-secret");
      } finally {
        db.close();
      }
      host = await startPackagedServe(root, env);
      const restarted = createClient({ baseUrl: host.baseUrl, token: host.descriptor.token });
      await waitFor(async () => (await restarted.account.projectSyncStatus(project.id)).state === "needs-attention");
      const { note } = await command<{ note: { value: { content: string } } }>("read");
      expect(note.value.content).toBe("healthy after corrupt update");
      // Record text, including the 1 MB save, never reaches the relay readable: not in updates,
      // latest states or the blobs that hold latest-state chunks and files.
      const payloads = [...peer.documents.values()].flatMap((document) => [
        ...(document.payload ? [Buffer.from(document.payload, "base64")] : []),
        ...document.updates.map((update) => Buffer.from(String(update.payload), "base64")),
      ]);
      for (const bytes of [...payloads, ...peer.blobContents()])
        expect(Buffer.from(bytes).toString("latin1")).not.toContain("packaged-secret");
    } finally {
      await stopProcess(host.child);
      await peer.stop();
      await rm(root, { recursive: true, force: true });
    }
  },
  PACKAGED_TEST_TIMEOUT,
);
