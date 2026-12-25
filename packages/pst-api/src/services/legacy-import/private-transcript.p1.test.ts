import { expect, test } from "bun:test";
import { mkdtemp, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb, createExtensionStorageDBService } from "pst-db";
import { createAssetBytesStorage, createFilesStorageService, readableFilePath } from "pst-storage";
import { historyItemId, historyOwnerKey } from "../core-records/history/identity";
import { transcriptSchema } from "../core-records/history/transcript";
import { createPersonalHistoryStore } from "../personal-history/store";
import { recordAssetByteOwner } from "../record-storage/asset-identity";
import { privateFile } from "../records/space-file";
import { stageSqliteRecords } from "./preferences";
import { openPreferenceStage } from "./relay-verification";

const principal = { managerOrigin: "https://manager.example/one", accountId: "account" };
const userId = historyOwnerKey(principal);
const owner = recordAssetByteOwner({ projectId: "p", ownerId: "core", space: { type: "private", userId } });
const data = Buffer.from(JSON.stringify([{ content: "🦊東京".repeat(220000) }]));
const seed = async (home: string, other = false) => {
  const storageRoot = join(home, "files-storage");
  const files = createFilesStorageService(storageRoot);
  const file = files.writeFile("p", "f", data);
  const db = await createDb({ path: join(home, "pstdio.db") });
  try {
    await db.pglite.exec(
      "INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','example','PS',now(),now())",
    );
    await db.pglite.query(
      `INSERT INTO files(id,project_id,file_name,file_kind,storage_path,size_bytes,hash,created_at,updated_at)
 VALUES ('f','p','log.json','text',$1,$2,$3,now(),now())`,
      [file, data.length, files.computeHash(data)],
    );
    await db.pglite.exec(
      "INSERT INTO sessions(id,title,project_id,session_file_id,created_at,updated_at) VALUES ('s','Session','p','f',now(),now())",
    );
    const service = createExtensionStorageDBService(db.db);
    const deviceId = await service.logs.writerId();
    const history = (managerOrigin: string) =>
      createPersonalHistoryStore({
        ...principal,
        managerOrigin,
        projectId: "p",
        documents: service.documents,
        index: service.personalHistoryIndex,
        logs: service.logs,
      });
    await history(other ? "https://manager.example/two" : principal.managerOrigin).claimLocalRecords("sessions", ["s"]);
    const { rows } = await db.pglite.query<{ row: Record<string, unknown> }>(
      "select row_to_json(s) as row from sessions s where id='s'",
    );
    await history(principal.managerOrigin).writeRecords(
      "sessions",
      { id: deviceId, name: "mine", ownerId: "account" },
      [{ ...rows[0]!.row, id: "s", anchors_json: [] }],
    );
    await service.flushStatistics();
    return { file, files, input: { home, storageRoot, deviceId, projects: [], release: "0.53.0", startedAt: 93 } };
  } finally {
    await db.close();
  }
};

test("a local transcript is served from the original inode after resume, replacement and deletion", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-history-file-"));
  try {
    const { input, files, file } = await seed(home);
    await writeFile(file, Buffer.alloc(data.length));
    await expect(stageSqliteRecords(input)).rejects.toThrow("Asset integrity");
    expect((await stat(file)).nlink).toBe(1);
    await writeFile(file, data);
    await stageSqliteRecords(input);
    await stageSqliteRecords(input);
    expect((await stat(file)).nlink).toBeGreaterThan(1);
    const store = openPreferenceStage(join(home, "upgrade/staged"), "p", privateFile(userId));
    try {
      const item = store.get(`core:${historyItemId("session", input.deviceId, "s")}`);
      const transcript = transcriptSchema.parse(item?.val.transcript);
      expect(transcript.chunks).toHaveLength(3);
      expect(transcript.sha256).toBe(files.computeHash(data));
      const readable = await readableFilePath(file, "transcript.txt");
      files.writeFileAtPath(file, Buffer.from("updated"));
      expect(await Bun.file(readable).text()).toBe("updated");
      expect((await stat(readable)).ino).toBe((await stat(file)).ino);
      files.deleteFile(file);
      const assets = createAssetBytesStorage(input.storageRoot);
      const result = [];
      for (const { $asset } of transcript.chunks) {
        await assets.verify(owner, $asset);
        result.push(Buffer.from(await new Response(await assets.open(owner, $asset)).arrayBuffer()));
        await expect(assets.open({ ...owner, extensionId: "other" }, $asset)).rejects.toThrow();
      }
      expect(Buffer.concat(result).equals(data)).toBe(true);
      const first = transcript.chunks[0]!.$asset;
      expect(await assets.removeUnreachableVersion(owner, first.sha256, Date.now() + 1000)).toBe(true);
      await expect(assets.verify(owner, first)).rejects.toThrow();
      await assets.verify(owner, transcript.chunks[1]!.$asset);
      await assets.purgeOwner(owner);
      await expect(assets.verify(owner, transcript.chunks[1]!.$asset)).rejects.toThrow();
    } finally {
      store.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);

test("a local transcript cannot be claimed by a different manager path", async () => {
  const home = await mkdtemp(join(tmpdir(), "ps-history-owner-"));
  try {
    const { input, file } = await seed(home, true);
    await expect(stageSqliteRecords(input)).rejects.toThrow("Private history file ownership mismatch");
    expect((await stat(file)).nlink).toBe(1);
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 60000);
