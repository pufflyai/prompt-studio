import { writeFileSync } from "node:fs";
import { join } from "node:path";

export const writeStoragePackageConsumer = (directory: string) => {
  writeFileSync(
    join(directory, "storage-consumer.ts"),
    `
import { projectRecordId } from "@pstdio/sdk/data";
import type { ExtensionStorageApi, RecordCommit, RecordOutcome } from "@pstdio/sdk/extensions";

export const kinds = { note: { text: ["/body"] } };
export async function verifyStorage({ records, assets }: ExtensionStorageApi) {
  const id = projectRecordId(records.projectId, "note");
  const kind = "note";
  const body = "界".repeat(410000);
  await records.commit({ operationId: "seed", edits: [{ id, kind, replace: { title: "seeded", body } }] });
  const note = await records.get(id);
  if (note?.value.body !== body) throw new Error("Declared text was not restored");
  const asset = await assets.stage({ operationId: "save", source: new Blob(["retained"]) });
  await assets.verifyComplete([asset]);
  const group: RecordCommit = {
    operationId: "save", conditional: true, localGuards: [{ id, at: note.at }],
    edits: [{ id, kind, replace: { body, title: "first", $asset: asset } }],
  };
  const saved: RecordOutcome = await records.commit(group);
  if (saved.state !== "saved-locally") throw new Error("Local save invented relay acceptance");
  const other = await records.commit({ ...group, operationId: "other", edits: [{ id, kind, set: { "/title": "second" } }] });
  if (other.state !== "refused" || (await records.get(id))?.value.title !== "first")
    throw new Error("A stale conditional save was not refused atomically");
  const current = await records.commit({ operationId: "current", edits: [{ id, kind, set: { "/title": "second" } }] });
  if (current.state !== "saved-locally" || (await records.get(id))?.value.title !== "second")
    throw new Error("Save without a revision did not edit the current value");
  await records.commit(group);
  if ((await records.get(id))?.value.title !== "second") throw new Error("Retrying an earlier operation overwrote a later save");
  if (await new Response(await assets.read(asset)).text() !== "retained") throw new Error("Asset bytes were lost");
}
`,
  );
  writeFileSync(
    join(directory, "storage-bun.ts"),
    `
import { createMemoryRecords, createMemoryRecordDevices } from "@pstdio/sdk/testing/bun";
import { kinds, verifyStorage } from "./storage-consumer";

const local = createMemoryRecords({ kinds });
try {
  await verifyStorage(local.storage);
} finally {
  await local.close();
}
const pair = createMemoryRecordDevices({ kinds: { setting: {} } });
try {
  const [first, second] = pair.devices.map(({ records }) => records);
  const target = { id: "setting", kind: "setting" };
  await first.commit({ operationId: "seed", edits: [{ ...target, replace: { title: "Before", enabled: false } }] });
  await pair.merge();
  await first.commit({ operationId: "title", edits: [{ ...target, set: { "/title": "After" } }] });
  await second.commit({ operationId: "enable", edits: [{ ...target, set: { "/enabled": true } }] });
  await pair.merge();
  for (const [index, records] of [first, second].entries()) {
    const row = await records.get(target.id);
    if (row?.value.title !== "After" || !row.value.enabled) throw new Error("Offline device edits were lost");
    await records.commit({
      operationId: "conflict", conditional: true, observed: row.at,
      edits: [{ ...target, set: { "/title": index === 0 ? "Left" : "Right" } }],
    });
  }
  await pair.merge();
  const losing = await second.outcome("conflict");
  if ((await first.outcome("conflict"))?.state !== "synced" || losing?.state !== "refused" ||
      losing.conflicts[0]?.path !== "/title") throw new Error("Missing ordered conflict");
  for (const records of [first, second]) {
    if ((await records.get(target.id))?.value.title !== "Left") throw new Error("The devices disagreed");
  }
} finally {
  await pair.close();
}
`,
  );
};
