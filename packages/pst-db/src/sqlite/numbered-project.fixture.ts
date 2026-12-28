// Creation-only experiment. Compare atomic project writes before extending
// the mutable host. No upload or settlement runs against this file.
import { Database } from "bun:sqlite";
import { compileOrderedGroup, type OrderedOperation, projectBoundedOrderedOperation } from "pst-sync/records";
import {
  canonicalJson,
  fingerprint,
  type Json,
  jsonSchema,
  type Scope,
  scopeSchema,
  storageLimits,
} from "pst-sync-contracts";

interface Create {
  operationId: string;
  recordId: string;
  resourceId: string;
  kind: string;
  prefix: string;
  number: number;
  value: Json;
}
type Summary = { position: string; group: string; fields: Json };
const application = 0x50534e31;
const schema = `
 CREATE TABLE project(singleton INTEGER PRIMARY KEY CHECK(singleton=1),account TEXT NOT NULL,project TEXT NOT NULL) STRICT;
 CREATE TABLE claims(
  resource TEXT PRIMARY KEY, label TEXT UNIQUE NOT NULL,body TEXT NOT NULL
 ) STRICT, WITHOUT ROWID;
 CREATE TABLE cards(
  owner TEXT NOT NULL, id TEXT NOT NULL,resource TEXT NOT NULL REFERENCES claims(resource),
  body TEXT NOT NULL, position TEXT NOT NULL,fields TEXT NOT NULL,
  PRIMARY KEY(owner,id)
 ) STRICT, WITHOUT ROWID;
 CREATE INDEX page ON cards(owner,position,id);
 CREATE TABLE groups_by_owner(owner TEXT NOT NULL,category TEXT NOT NULL,total INTEGER NOT NULL,
 PRIMARY KEY(owner,category)) STRICT, WITHOUT ROWID;
 CREATE TABLE requests(seq INTEGER PRIMARY KEY,owner TEXT NOT NULL,operation TEXT NOT NULL,request TEXT NOT NULL,
  identity_op TEXT NOT NULL,record_op TEXT NOT NULL,UNIQUE(owner,operation)) STRICT;
 -- seq is the rowid. SQLite uses it to break equal-owner ties in queue order.
 CREATE INDEX queued ON requests(owner);
 PRAGMA application_id=${application};PRAGMA user_version=1;`;

function open(path: string, scope: Scope) {
  const db = new Database(path, { strict: true, create: true });
  try {
    db.exec("PRAGMA busy_timeout=1000;PRAGMA synchronous=FULL;PRAGMA foreign_keys=ON");
    db.transaction(() => {
      const tag = db.query<{ application_id: number }, []>("PRAGMA application_id").get()!.application_id;
      const version = db.query<{ user_version: number }, []>("PRAGMA user_version").get()!.user_version;
      if (!tag && !version && !db.query("SELECT 1 FROM sqlite_schema LIMIT 1").get()) {
        db.exec(schema);
        db.run("INSERT INTO project VALUES(1,?,?)", [scope.accountId, scope.workbenchId]);
      } else if (tag !== application || version !== 1) throw Error("Unknown numbered project format");
      if (!db.query("SELECT 1 FROM project WHERE account=? AND project=?").get(scope.accountId, scope.workbenchId))
        throw Error("Wrong project owner");
    }).immediate();
    db.exec("PRAGMA journal_mode=WAL");
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

const key = (value: string) => {
  if (!value || value.includes("\0") || Buffer.from(value).toString() !== value) throw Error("Invalid key");
  return value;
};
const bounded = (n: number) => {
  if (!Number.isSafeInteger(n) || n <= 0 || n > storageLimits.queryLimit) throw Error("Invalid limit");
  return n;
};
async function prepare(operationId: string, recordId: string, replace: Json) {
  const op = await compileOrderedGroup({ operationId, edits: [{ recordId, replace }] }, new Map());
  const rows = await projectBoundedOrderedOperation(new Map(), op, new Map());
  if (rows.length !== 1 || rows[0]!.deleted) throw Error("Creation refused");
  return { body: JSON.stringify(rows[0]), envelope: JSON.stringify(op) };
}

export function numberedProject(path: string, input: Scope, project: (value: Json) => Summary) {
  const scope = scopeSchema.parse(input);
  key(scope.accountId);
  key(scope.workbenchId);
  const owner = key(scope.extensionId);
  if (owner === "pstdio") throw Error("Reserved core owner");
  const db = open(path, scope);
  const prior = db.query<{ request: string }, [string, string]>(
    "SELECT request FROM requests WHERE owner=? AND operation=?",
  );
  const create = async (source: Create) => {
    const data = structuredClone(source);
    const { recordId, operationId, resourceId, kind, prefix, number, value } = data;
    if (!Number.isSafeInteger(number) || number <= 0) throw Error("Invalid number");
    const request = await fingerprint(jsonSchema.parse(data));
    // Core IDs live in the global stream. Scope the request identity even if
    // two extensions supply the same operation and local record IDs.
    const identity = await fingerprint([owner, key(operationId)]);
    const [core, local] = await Promise.all([
      prepare(identity, key(resourceId), {
        id: resourceId,
        extensionId: owner,
        kind: key(kind),
        prefix: key(prefix),
        value: number,
        aliases: [],
      }),
      prepare(operationId, key(recordId), value),
    ]);
    db.transaction(() => {
      const saved = prior.get(owner, operationId);
      if (saved) {
        if (saved.request !== request) throw Error("Operation identity reused");
        return;
      }
      db.run("INSERT INTO claims VALUES(?,?,?)", [resourceId, `${prefix}-${number}`, core.body]);
      const summary = project(value);
      db.run("INSERT INTO cards VALUES(?,?,?,?,?,?)", [
        owner,
        recordId,
        resourceId,
        local.body,
        key(summary.position),
        canonicalJson(jsonSchema.parse(summary.fields)),
      ]);
      db.run("INSERT INTO groups_by_owner VALUES(?,?,1) ON CONFLICT(owner,category) DO UPDATE SET total=total+1", [
        owner,
        key(summary.group),
      ]);
      if (db.query("SELECT 1 FROM groups_by_owner WHERE owner=? LIMIT 1 OFFSET ?").get(owner, storageLimits.queryLimit))
        throw Error("Too many groups");
      db.run("INSERT INTO requests(owner,operation,request,identity_op,record_op) VALUES(?,?,?,?,?)", [
        owner,
        operationId,
        request,
        core.envelope,
        local.envelope,
      ]);
    }).immediate();
  };
  const page = db.transaction((limit: number) => {
    const rows = db
      .query<
        { id: string; number: string; fields: string },
        [string, number]
      >(`SELECT c.id,n.label AS number,c.fields FROM cards c
   JOIN claims n ON c.resource=n.resource WHERE c.owner=? ORDER BY c.position,c.id LIMIT ?`)
      .all(owner, bounded(limit));
    const groups = db
      .query<{ category: string; total: number }, [string]>(
        "SELECT category,total FROM groups_by_owner WHERE owner=? ORDER BY category",
      )
      .all(owner);
    return { rows: rows.map((row) => ({ ...row, fields: JSON.parse(row.fields) as Json })), groups };
  });
  // Each creation has two envelopes. The caller limits creations.
  const pending = (limit: number) =>
    db
      .query<{ identity_op: string; record_op: string }, [string, number]>(
        "SELECT identity_op,record_op FROM requests WHERE owner=? ORDER BY seq LIMIT ?",
      )
      .all(owner, bounded(limit))
      .flatMap((row) => [
        { extensionId: "pstdio", operation: JSON.parse(row.identity_op) as OrderedOperation },
        { extensionId: owner, operation: JSON.parse(row.record_op) as OrderedOperation },
      ]);
  return {
    create,
    page,
    pending,
    [Symbol.dispose]() {
      db.close();
    },
  };
}
