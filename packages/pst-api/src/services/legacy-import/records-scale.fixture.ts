import { join } from "node:path";
import { DEFAULT_DATA_TABLE_SETTINGS, savedViewsKind } from "@pstdio/sdk/extensions";
import { EMPTY_VIEW_FILTER } from "pst-api-contracts";
import {
  createDb,
  createExtensionResourceSequencesDBService,
  createExtensionStorageDBService,
  createResourceLinksDBService,
} from "pst-db";
import { seedScaleRecords } from "pst-db/test-fixtures";
import { createFilesStorageService } from "pst-storage";
import { createSyncSpace } from "pst-sync/encryption";
import { createFileConnectionSecretStore } from "../../features/extensions/connection-secret-store";
import { createPersonalHistoryStore } from "../personal-history/store";
import { createLegacyBridge } from "../relay/legacy-bridge";
import { stageSqliteRecords } from "./preferences";
import { fixture, owner, project } from "./records.fixture";
export const credentialRef = "41000000-9001-4f01-9190-123456789012";
export const credentialValue = "雪🔐".repeat(900);
const scope = { projectId: "p", extensionId: owner };
export const documentKey = "a".repeat(64);
export const largeText = "🦊東京".repeat(120000);
const scaleInput = async (home: string, deviceId: string, startedAt: number) => {
  const space = await createSyncSpace({
    projectId: "p",
    spaceOwner: null,
    keys: [{ generation: 1, secret: Buffer.alloc(32, 7).toString("base64url") }],
  });
  return {
    home,
    deviceId,
    startedAt,
    release: "0.53.0",
    projects: [{ ...project, space }],
    declarations: [
      {
        ...scope,
        kinds: {
          "saved-view": savedViewsKind,
          invoice: { indexes: [{ orderBy: ["rank"] }] },
          task: { refs: "/links", upgrade: { prefix: "ticket:" } },
        },
      },
    ],
  };
};

export const seedMixed = async (home: string, count: number) => {
  await fixture(home, true, false, 0);
  const source = await createDb({ path: join(home, "pstdio.db") });
  const storage = createExtensionStorageDBService(source.db);
  const files = createFilesStorageService(join(home, "storage"));
  try {
    await createFileConnectionSecretStore(join(home, "storage")).set(credentialValue, credentialRef);
    await seedScaleRecords(source, count);
    const bytes = Buffer.from(JSON.stringify([{ content: largeText }]));
    await source.pglite.query(
      `INSERT INTO files(id,project_id,file_name,file_kind,storage_path,size_bytes,hash,created_at,updated_at)
 VALUES ('f','p','log.json','text',$1,$2,$3,now(),now())`,
      [files.writeFile("p", "f", bytes), bytes.length, files.computeHash(bytes)],
    );
    await source.pglite.exec(`
   INSERT INTO sessions(id,title,project_id,session_file_id,created_at,updated_at) VALUES ('s','Session','p','f',now(),now());
   INSERT INTO credentials(id,extension_id,contribution_id,provider,auth_type,scopes,secret_ref,created_at,updated_at)
   VALUES ('cred','example.notes','auth','test','bearer',ARRAY['read','write'],'${credentialRef}',now(),now());
   INSERT INTO automation_runs(id,project_id,principal,command_id,idempotency_key,input_hash,input_json,status,created_at)
   VALUES ('run','p','test','example.command.run','key','digest','{}','queued',now());
   INSERT INTO skills(id,project_id,name,description,created_at,updated_at) VALUES ('first','p','deploy','Deploy from source',now(),now());
  `);
    const skill = Buffer.from(`# Deploy\n${largeText}`);
    await source.pglite.query(
      `INSERT INTO files(id,project_id,owner,path,file_name,file_kind,storage_path,size_bytes,hash,created_at,updated_at)
   VALUES ('skill','p','skill:first','SKILL.md','SKILL.md','text',$1,$2,$3,now(),now())`,
      [files.writeFile("p", "skill", skill), skill.length, files.computeHash(skill)],
    );
    await source.pglite.query(
      `INSERT INTO board_views
   (id,project_id,extension_id,board_id,title,settings,filter,sort_order,is_default,created_at,updated_at)
   VALUES ('a','p','example.notes','tasks','Board',$1,$2,1,true,now(),now())`,
      [DEFAULT_DATA_TABLE_SETTINGS, EMPTY_VIEW_FILTER],
    );
    const deviceId = await storage.logs.writerId();
    const history = createPersonalHistoryStore({
      ...project,
      projectId: "p",
      documents: storage.documents,
      index: storage.personalHistoryIndex,
      logs: storage.logs,
    });
    await history.claimLocalRecords("sessions", ["s"]);
    const { rows } = await source.pglite.query<{ row: Record<string, unknown> }>(
      "select row_to_json(s) as row from sessions s where id='s'",
    );
    await history.writeRecords("sessions", { id: deviceId, name: "mine", ownerId: "account" }, [
      { ...rows[0]!.row, id: "s", anchors_json: [] },
    ]);
    const numbers = createExtensionResourceSequencesDBService(source.db);
    const { id } = await numbers.allocate({ ...scope, kind: "ticket", prefix: "N" });
    const ticket = { ...scope, type: "ticket", id, label: "Fix", shorthand: "N-1" };
    const extOwner = { workbenchId: "p", extensionId: owner };
    await storage.openNativeTextDocument({ owner: extOwner, fileId: documentKey }).seed(largeText);
    const records = (await storage.open({ owner: extOwner })).scopedRecords("project", "p");
    await records.commit({
      operationId: "tasks",
      edits: [
        { recordId: records.id(`ticket:${id}`), replace: { id } },
        { recordId: records.id("ticket:another"), replace: { id: "another" } },
      ],
    });
    await createResourceLinksDBService(source.db).add(ticket, [
      { ...scope, type: "ticket", id: "another", label: "Other", role: "source" },
    ]);
    await numbers.flush();
    await storage.flushStatistics();
    const input = await scaleInput(home, deviceId, 101);
    const documentId = await input.projects[0]!.space.documentId(JSON.stringify([owner, "record-stream-v2"]));
    const receipt = createLegacyBridge(project, join(home, "state")).document(null, documentId);
    await receipt.freeze();
    await receipt.complete(5);
    return input;
  } finally {
    await source.close();
  }
};

if (import.meta.main) {
  const [home, deviceId, stop] = process.argv.slice(2);
  let expected = Number(stop) - 25000;
  await stageSqliteRecords(await scaleInput(home, deviceId, 102), ({ copied }) => {
    expected += 1000;
    if (copied !== expected) throw new Error(`Expected page through ${expected}, got ${copied}`);
    if (copied === Number(stop)) process.kill(process.pid, "SIGKILL");
  });
}
