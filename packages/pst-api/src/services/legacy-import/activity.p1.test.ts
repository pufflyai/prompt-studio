import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resourceKey } from "pst-api-contracts/extension-kernel";
import { createDb, createExtensionStorageDBService } from "pst-db";
import { createSqliteCoreServices, openSqliteDatabase } from "pst-db/sqlite";
import { createAssetBytesStorage } from "pst-storage";
import type { AssetStore } from "pst-sync";
import { createSyncSpace } from "pst-sync/encryption";
import { activityStorageOwner, createResourceActivityStore } from "../../features/activity/resource-activity-store";
import { activityAttachmentId, activityEntryId, activityHash } from "../core-records/activity-values";
import { createAppRecordsServices } from "../records/service";
import { stageSqliteRecords } from "./preferences";
import { openPreferenceStage } from "./relay-verification";

const owner = activityStorageOwner("p");
const ref = { projectId: "p", extensionId: "example.notes", type: "note", id: "one" };
const author = { type: "user" as const, id: "person", name: "Person" };
const body = "日本語".repeat(140000);
const content = Buffer.from("proof");
const seed = async (home: string, joined: boolean) => {
  const db = await createDb({ path: join(home, "pstdio.db") });
  try {
    await db.pglite.exec(
      "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','PS',now(),now())",
    );
    if (joined)
      await db.pglite.query('INSERT INTO owners(project_id,extension_id,joined,"after") VALUES ($1,$2,true,2)', [
        "p",
        owner.extensionId,
      ]);
    const bytes = createAssetBytesStorage(join(home, "storage"));
    const assets: AssetStore = {
      async verifyComplete(refs) {
        for (const ref of refs) await bytes.verify(owner, ref);
      },
      read: (ref) => bytes.open(owner, ref),
      async receive() {
        throw new Error("unexpected download");
      },
    };
    const storage = createExtensionStorageDBService(db.db);
    const stage = async (id: string, text: string, mediaType = "text/markdown") => {
      const asset = {
        sha256: createHash("sha256").update(text).digest("hex"),
        byteLength: Buffer.byteLength(text),
        mediaType,
      };
      await bytes.append(owner, id, 0, new Blob([text]).stream());
      await bytes.publish(owner, id, asset);
      return asset;
    };
    const activity = createResourceActivityStore(storage, "p", {
      assets,
      stage,
      read: async (asset) => new Response(await assets.read(asset)).text(),
    });
    const { records } = await storage.open({ owner, assets });
    const scope = resourceKey(ref);
    const asset = await stage("file", content.toString(), "text/plain");
    const id = activityHash([scope, "upload", "proof.txt", asset.mediaType, asset.sha256]);
    const attachment = { id, name: "proof.txt", mimeType: asset.mediaType, sha256: asset.sha256, size: content.length };
    await records.commit({
      operationId: "upload",
      edits: [
        { recordId: `attachment/${id}`, replace: { scope, attachment }, asset },
        { recordId: `attachment-key/${activityHash([scope, "upload"])}`, replace: { id } },
      ],
    });
    const input = { kind: "comment" as const, key: "comment-1", body, attachmentIds: [id] };
    const comment = await activity.append(ref, input, author);
    const reply = await activity.append(
      ref,
      { key: "reply-1", kind: "comment", body: "I agree", replyToId: comment.id },
      author,
    );
    const implementation = await activity.append(
      ref,
      { key: "implementation", kind: "implementation", body: "Ready" },
      author,
    );
    const review = await activity.append(
      ref,
      {
        key: "review",
        kind: "review",
        body: "See finding",
        implementationId: implementation.id,
        verdict: "changes_requested",
        findings: [{ severity: "minor", body: "Check the data", path: "example.ts", startLine: 42 }],
      },
      { ...author, id: "reviewer" },
    );
    const finding = await activity.append(
      ref,
      { key: "answer", kind: "comment", body: "Addressed", reviewFinding: { reviewId: review.id, index: 0 } },
      author,
    );
    await storage.flushStatistics();
    const space = await createSyncSpace({
      projectId: "p",
      spaceOwner: null,
      keys: [{ generation: 1, secret: Buffer.alloc(32, 3).toString("base64url") }],
    });
    return {
      options: {
        home,
        deviceId: "device",
        release: "0.53.0",
        startedAt: 111,
        projects: joined
          ? [
              {
                workbenchId: "p",
                space,
                accountId: "account",
                managerOrigin: "https://manager.example",
                relayOrigin: "https://relay.example",
              },
            ]
          : [],
      },
      comment,
      review,
      finding,
      reply,
      input,
      attachment,
    };
  } finally {
    await db.close();
  }
};

test.each([
  true,
  false,
])("activity comments, replies, files and retries use their core addresses after staging, joined=%p", async (joined) => {
  const home = await mkdtemp(join(tmpdir(), "ps-activity-"));
  try {
    const { options, comment, reply, review, finding, input, attachment } = await seed(home, joined);
    await stageSqliteRecords(options);
    expect((await stageSqliteRecords(options)).records).toMatchObject({ live: 7, pending: joined ? 6 : 0 });
    const staged = join(home, "upgrade/staged");
    const store = openPreferenceStage(staged, "p", "project.db");
    try {
      expect(store.count("core/activity")).toBe(7);
      expect(
        store.referencePage({ id: `core:${activityEntryId(review.id)}`, dir: "in", role: "finding", limit: 10 }).rows,
      ).toMatchObject([{ src: `core:${activityEntryId(finding.id)}` }]);
      const id = `core:${activityEntryId(comment.id)}`;
      expect(store.referencePage({ id, dir: "in", limit: 10 }).rows).toMatchObject([
        { role: "reply", src: `core:${activityEntryId(reply.id)}` },
      ]);
      expect(store.referencePage({ id, dir: "out", role: "attachment", limit: 10 }).rows).toMatchObject([
        { dst: `core:${activityAttachmentId(attachment.id)}` },
      ]);
    } finally {
      store.close();
    }
    const storageRoot = join(home, "storage");
    const connection = openSqliteDatabase({ home: staged, experimental: true });
    const manager = createAppRecordsServices({
      home: staged,
      storageRoot,
      local: createSqliteCoreServices(connection.db),
      deviceId: "device",
    });
    try {
      const activity = manager.core.resourceActivity({ projectId: "p" });
      expect(await activity.get(ref, comment.id)).toEqual(comment);
      expect(await activity.append(ref, input, author)).toEqual(comment);
      expect((await activity.query(ref)).items).toHaveLength(5);
      expect((await activity.get(ref, finding.id)).quote).toBe("Finding 1 · example.ts:42 · Check the data");
      expect(await activity.unresolved(ref)).toBe(2);
      expect(
        await activity.attach(ref, {
          key: "upload",
          name: attachment.name,
          mimeType: attachment.mimeType,
          data: content,
        }),
      ).toEqual(attachment);
      await expect(activity.append(ref, { ...input, body: "changed" }, author)).rejects.toThrow("key");
    } finally {
      await manager.records.close();
      connection.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("an attachment with an unrelated resource scope cannot be imported with a comment", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-activity-scope-"));
  try {
    const { options, attachment } = await seed(home, false);
    const db = await createDb({ path: join(home, "pstdio.db") });
    try {
      await db.pglite.query("UPDATE records SET value=jsonb_set(value,'{scope}',$1::jsonb) WHERE record_id=$2", [
        JSON.stringify(resourceKey({ ...ref, id: "other" })),
        `attachment/${attachment.id}`,
      ]);
    } finally {
      await db.close();
    }
    await expect(stageSqliteRecords(options)).rejects.toThrow("Unresolved legacy Activity attachment");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
