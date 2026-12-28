import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openReservations } from "./reservations";

const scope = { accountId: "account", workbenchId: "p", extensionId: "pstdio.planner" };
const declaration = { scope, kind: "ticket", prefix: "P", first: 7000 };
test("a core reservation survives a skipped ticket and stays unique across writers", async () => {
  const root = mkdtempSync(join(tmpdir(), "numbers-"));
  const path = join(root, "numbers.sqlite");
  try {
    let gap = "";
    {
      using a = openReservations({ path, ...declaration });
      using b = openReservations({ path, ...declaration });
      const first = await a.allocate();
      gap = first.id;
      expect(first.shorthand).toBe("P-7000");
      const batch = await Promise.all([a.allocate(), b.allocate(), a.allocate(), b.allocate()]);
      expect(batch.map((r) => r.shorthand).sort()).toEqual(["P-7001", "P-7002", "P-7003", "P-7004"]);
      for (const entry of batch) expect(b.identity(entry.id)).toMatchObject(entry);
      await expect(a.reserve([gap])).rejects.toThrow();
      await expect(b.reserve(["duplicate", "duplicate"])).rejects.toThrow();
    }
    using reopened = openReservations({ path, ...declaration });
    expect(reopened.identity(gap)).toMatchObject({ id: gap, shorthand: "P-7000" });
    expect(reopened.pending(10)).toHaveLength(5);
    expect(reopened.pending(1)[0]?.edits[0]?.recordId).toBe(gap);
    expect((await reopened.allocate()).shorthand).toBe("P-7005");
    expect(() => openReservations({ path, ...declaration, kind: "other" })).toThrow();
    expect(() => openReservations({ path, ...declaration, scope: { ...scope, extensionId: "other" } })).toThrow();
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
