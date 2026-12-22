import { afterEach, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalOrderer, Replica } from "../engine/replica";
import { openStore, type Store } from "./store";
import { createUpgradeJournal } from "./upgrade-journal";

const roots: string[] = [];
const stores: Store[] = [];
const kind = "test/note";
const schema = { [kind]: { text: ["/body"] } };
const fixture = () => {
  const home = mkdtempSync(join(tmpdir(), "rollback-saves-"));
  roots.push(home);
  const path = join(home, "records", "p", "project.db");
  const log = join(home, "upgrade", "since-upgrade.jsonl");
  let active = true;
  const start = () => createUpgradeJournal(home, () => active);
  const connect = (journal: ReturnType<typeof start>, filename = path) => {
    const store = openStore({ path: filename, schema, upgradeJournal: journal });
    stores.push(store);
    return new Replica({ store, device: "device", schema });
  };
  return {
    home,
    path,
    log,
    start,
    connect,
    dismiss: () => {
      active = false;
    },
  };
};
afterEach(() => {
  for (const store of stores.splice(0)) store.close();
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

test("rollback log includes local and queued writes across spaces until dismissed", () => {
  const f = fixture();
  const journal = f.start();
  const local = f.connect(journal);
  local.orderer = new LocalOrderer();
  const queued = f.connect(journal, join(f.home, "records", "q", "local-unclaimed.db"));
  const one = local.saveValue("a", kind, { body: "雪".repeat(420000) })!;
  const two = queued.saveValue("b", kind, { body: "offline" })!;
  expect(
    readFileSync(f.log, "utf8")
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line)),
  ).toEqual([
    { space: "p/project.db", save: one },
    { space: "q/local-unclaimed.db", save: two },
  ]);
  f.dismiss();
  local.saveValue("a", kind, { body: "later" });
  expect(existsSync(f.log)).toBe(false);
});

test("reopening retains only committed edits and finishes an interrupted append exactly once", () => {
  const f = fixture();
  const journal = f.start();
  const author = f.connect(journal);
  const first = author.saveValue("a", kind, { body: "first" })!;
  const before = readFileSync(f.log, "utf8");
  const { db } = author.store.idx;
  const next = { ...first, id: "later" };
  db.exec("BEGIN IMMEDIATE");
  journal.prepare(db, author.store.path, next);
  db.exec("ROLLBACK");
  author.store.close();
  const reopened = f.connect(f.start());
  expect(readFileSync(f.log, "utf8")).toBe(before);
  const current = reopened.store.idx.db;
  current.exec("BEGIN IMMEDIATE");
  journal.prepare(current, reopened.store.path, next);
  current.exec("COMMIT");
  reopened.store.close();
  const line = `${JSON.stringify({ space: "p/project.db", save: next })}\n`;
  writeFileSync(f.log, before + line.slice(0, 10));
  f.start();
  expect(readFileSync(f.log, "utf8")).toBe(before + line);
  f.start();
  expect(readFileSync(f.log, "utf8")).toBe(before + line);
});

test("a substituted log cannot divert a save or mutate the record", () => {
  const f = fixture();
  const journal = f.start();
  const author = f.connect(journal);
  const other = join(f.home, "other");
  writeFileSync(other, "original");
  symlinkSync(other, f.log);
  expect(() => author.saveValue("a", kind, { body: "not saved" })).toThrow();
  expect(author.store.get("a")).toBeUndefined();
  expect(readFileSync(other, "utf8")).toBe("original");
});

test("damage to the only pending copy of a committed save stops recovery", () => {
  const f = fixture();
  const journal = f.start();
  const author = f.connect(journal);
  const first = author.saveValue("a", kind, { body: "first" })!;
  const { db } = author.store.idx;
  db.exec("BEGIN IMMEDIATE");
  journal.prepare(db, author.store.path, { ...first, id: "later" });
  db.exec("COMMIT");
  author.store.close();
  const pending = join(f.home, "upgrade/since-upgrade.pending");
  writeFileSync(pending, readFileSync(pending, "utf8").replace("later", "other"));
  expect(() => f.start()).toThrow("damaged");
  expect(existsSync(pending)).toBe(true);
});

test("local refusal does not put a rejected edit into the rollback log", async () => {
  const f = fixture();
  const author = f.connect(f.start());
  author.orderer = new LocalOrderer();
  author.saveValue("a", kind, { title: "current" });
  const saved = readFileSync(f.log, "utf8");
  const peer = new Replica({ store: author.store, device: "other", schema });
  peer.orderer = new LocalOrderer();
  const refused = peer.save([{ id: "a", kind, set: { "/title": "stale" } }], { conditional: true, base: 0 });
  expect((await peer.outcome(refused.id))?.status).toBe("refused");
  expect(readFileSync(f.log, "utf8")).toEqual(saved);
});

for (const timing of ["before", "after"])
  test(`rollback recovery survives process death ${timing} the records commit`, async () => {
    const f = fixture();
    const child = Bun.spawn(
      [
        process.execPath,
        "-e",
        `
 import {createUpgradeJournal,openStore,Replica,LocalOrderer} from ${JSON.stringify(new URL("../index.ts", import.meta.url).href)};
 const journal=createUpgradeJournal(${JSON.stringify(f.home)},()=>true);
 const prepare=journal.prepare;
 journal.prepare=(...args)=>{
   prepare(...args);
   const crash=()=>process.kill(process.pid,"SIGKILL");
   if(${JSON.stringify(timing)}==="before")crash();
   return crash;
 };
 const schema=${JSON.stringify(schema)};
 const store=openStore({path:${JSON.stringify(f.path)},schema,upgradeJournal:journal});
 const author=new Replica({store,device:"test",schema});
 author.orderer=new LocalOrderer();
 author.saveValue("a","test/note",{title:"saved"});
 `,
      ],
      { stdout: "ignore", stderr: "pipe" },
    );
    const errors = await new Response(child.stderr).text();
    await child.exited;
    expect(child.signalCode, errors).toBe("SIGKILL");
    const author = f.connect(f.start());
    expect(author.store.get("a")?.val.title).toBe(timing === "after" ? "saved" : undefined);
    expect(existsSync(f.log)).toBe(timing === "after");
    if (timing === "after") expect(JSON.parse(readFileSync(f.log, "utf8")).save.changes[0].id).toBe("a");
  });
