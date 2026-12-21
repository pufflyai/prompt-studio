import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { projectCollectionItemId } from "@pstdio/sdk/data";
import { journals, scaleRow, seedReleasedInvoices } from "pst-db/test-fixtures";
import { convertSqliteHome } from "./preferences";
import { openPreferenceStage } from "./relay-verification";

const verifyInvoices = (home: string, version: string, count: number) => {
  const store = openPreferenceStage(home, "p", "project.db");
  try {
    const resources = version === "0.46.0";
    // The existing 0.48 → 0.49 local reset expires settled deletions before the SQLite inventory.
    const reset = version === "0.48.0";
    expect(store.count("example.notes/invoice")).toBe(resources ? count : count * 0.99);
    expect(store.storedCount()).toBe(reset ? count * 0.99 : count);
    expect(store.pending()).toEqual([]);
    for (let n = 0; n < count; n++) {
      const row = scaleRow(n);
      const record = store.get(`example.notes:${projectCollectionItemId("p", "invoice", row.id)}`);
      if (resources || n % 100 !== 0) expect(record?.val).toEqual(row);
      else if (reset) expect(record).toBeFalsy();
      else expect(record?.deleted).toBe(true);
    }
  } finally {
    store.close();
  }
};
for (const journal of journals) {
  test(`SQLite opens project records from ${journal[0]} and retains the original home`, async () => {
    const home = await mkdtemp(join(tmpdir(), "ps-released-invoices-"));
    try {
      const count = 1000;
      await seedReleasedInvoices(home, journal, count);
      const original = await readFile(join(home, "pstdio.db/global/pg_control"));
      const input = {
        home,
        deviceId: "device",
        projects: [],
        release: "0.53.0",
        startedAt: 91,
        declarations: [
          { projectId: "p", extensionId: "example.notes", kinds: { invoice: { indexes: [{ orderBy: ["rank"] }] } } },
        ],
      };
      await convertSqliteHome(input);
      verifyInvoices(home, journal[0], count);
      await convertSqliteHome(input);
      verifyInvoices(home, journal[0], count);
      expect(await readFile(join(home, "backups/sqlite-upgrade-91/pstdio.db/global/pg_control"))).toEqual(original);
    } finally {
      await rm(home, { recursive: true, force: true });
    }
  }, 30000);
}
