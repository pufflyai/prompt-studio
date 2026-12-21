import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDb } from "pst-db";
import { prepareOrderedText } from "pst-sync/records";
import { mergeText, openStore, textEdit } from "pstdio-records";
import { stageSqliteRecords } from "./preferences";
import { address, fixture, owner } from "./records.fixture";

test("declared fields that were never opened in the old editor have a stable first edit after conversion", async () => {
  const home = await mkdtemp(join(tmpdir(), "upgrade-first-text-"));
  try {
    await fixture(home, false, false, 0);
    const recordId = "ticket:42";
    const value = {
      title: "退屈しない",
      data: { body: "First line\nSecond line", caption: "" },
      label: "Plain metadata",
    };
    const db = await createDb({ path: join(home, "pstdio.db") });
    try {
      await db.pglite.query(
        `INSERT INTO records(owner_id,record_id,deleted,value,record_lifetime,revision,meta)
      SELECT id,$1,false,$2::jsonb,'initial','revision',$3::jsonb FROM owners WHERE extension_id=$4`,
        [
          recordId,
          JSON.stringify(value),
          JSON.stringify({ order: [], stamps: [], body: { keys: ["value"], extra: {}, nativeLifetimes: {} } }),
          owner,
        ],
      );
    } finally {
      await db.close();
    }
    const kinds = {
      note: { text: ["/title", "/body"] },
      ticket: { text: ["/title", "/data/body", "/data/caption", "/missing"], upgrade: { prefix: "ticket:" } },
    };
    const input = {
      home,
      deviceId: "device",
      release: "0.53.0",
      projects: [],
      declarations: [{ projectId: "p", extensionId: owner, kinds }],
    };
    await stageSqliteRecords(input);
    expect((await stageSqliteRecords(input)).writes).toBe(0);
    const store = openStore({ path: join(home, "upgrade/staged/records/p/project.db"), schema: {} });
    try {
      const row = store.get(`${owner}:${recordId}`)!;
      expect(row.val).toEqual(value);
      expect(Object.keys(row.texts!).sort()).toEqual(["/data/body", "/data/caption", "/title"]);
      const first = await prepareOrderedText({
        recordId,
        lifetime: "initial",
        path: ["value", "data", "body"],
        value: { value },
        replace: `${value.data.body}!`,
      });
      const state = row.texts!["/data/body"]!;
      expect(mergeText([state, first.update]).text).toBe(`${value.data.body}!`);
      expect(mergeText([state, textEdit(state, `${value.data.body}?`)]).text).toBe(`${value.data.body}?`);
      expect(mergeText([store.get(address)!.texts!["/title"]]).text).toBe("new");
      expect(mergeText([store.get(address)!.texts!["/body"]]).text).toBe("shared local");
    } finally {
      store.close();
    }
  } finally {
    await rm(home, { recursive: true, force: true });
  }
}, 30000);
