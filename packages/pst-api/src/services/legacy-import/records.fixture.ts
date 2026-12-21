import { join } from "node:path";
import { projectCollectionItemId } from "@pstdio/sdk/data";
import { createDb } from "pst-db";
import { openOrderedText, prepareOrderedOperation, prepareOrderedText } from "pst-sync/records";
import * as Y from "yjs";
export const project = {
  relayOrigin: "https://relay.example",
  managerOrigin: "https://manager.example",
  accountId: "account",
  workbenchId: "p",
};
const id = JSON.stringify(["project", "p", "collection", "note", "abc"]);
export const owner = "example.notes";
export const address = `${owner}:${projectCollectionItemId("p", "note", "abc")}`;
export const fixture = async (home: string, joined: boolean, wrongSeed = false, size = 1000) => {
  if (!Number.isSafeInteger(size) || size < 0) throw new Error("Invalid record count");
  const db = await createDb({ path: join(home, "pstdio.db") });
  try {
    await db.pglite.exec(`
      INSERT INTO projects(id,name,shorthand,created_at,updated_at) VALUES ('p','Project','P',now(),now());
      INSERT INTO extensions(id,install_name,extension_id,display_name,source_kind,source_path,created_at,updated_at)
       VALUES ('ref','notes','example.notes','Notes','local_path','/notes',now(),now());
      INSERT INTO project_extensions(project_id,extension_ref,enabled,created_at,updated_at) VALUES ('p','ref',true,now(),now());
      INSERT INTO preferences(scope,scope_id,extension_id,key,sync,value,project_id,updated_at) VALUES
       ('project','p','example.notes','team','team','true','p',now());
      INSERT INTO owners(project_id,extension_id,joined,"after") VALUES('p','example.notes',${joined},${joined ? 5 : 0});
      INSERT INTO records(owner_id,record_id,deleted,value,record_lifetime,revision,meta)
       SELECT o.id,'["project","p","collection","note","'||n||'"]',n=1,jsonb_build_object('z',n,'a',true),
       'initial','revision','{"order":[[["value"],["z","a"]]],"stamps":[],"body":{"keys":["value"],"extra":{},"nativeLifetimes":{}}}'
       FROM owners o CROSS JOIN generate_series(1,${size}) n WHERE o.extension_id='example.notes';
    `);
    const value = { value: { title: "old", body: "shared" } };
    const path = ["value", "body"];
    const { document, seed } = await openOrderedText(id, "initial", path, value);
    const state = Buffer.from(Y.encodeStateAsUpdate(document)).toString("base64");
    document.destroy();
    const saved = { state, seed, pending: [] };
    const base = {
      recordId: id,
      value,
      lifetime: "initial",
      deleted: false,
      stamps: {},
      texts: { "/value/body": saved },
    };
    const edit = await prepareOrderedText({
      recordId: id,
      lifetime: "initial",
      value,
      path,
      saved,
      replace: "shared local",
    });
    if (wrongSeed) edit.seed = "a".repeat(64);
    const operation = await prepareOrderedOperation(
      {
        operationId: "unsent",
        edits: [{ recordId: id, changes: [{ path: ["value", "title"], set: "new" }], texts: [edit] }],
      },
      new Map([[id, base]]),
    );
    await db.pglite.query(
      `INSERT INTO records(owner_id,record_id,deleted,value,record_lifetime,revision,base)
      SELECT id,$1,false,'{"title":"new","body":"shared local"}','initial','revision',$2 FROM owners WHERE extension_id=$3`,
      [id, Buffer.from(JSON.stringify(base)), owner],
    );
    await db.pglite.query(
      `INSERT INTO operations(owner_id,operation_id,fingerprint,envelope)
      SELECT id,'unsent',$1,$2 FROM owners WHERE extension_id=$3`,
      [operation.fingerprint, Buffer.from(JSON.stringify(operation)), owner],
    );
    return state;
  } finally {
    await db.close();
  }
};
