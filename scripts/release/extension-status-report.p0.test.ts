import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readExtensionStatus } from "./extension-status";

test("a packing error produces a Review row and leaves other extensions reportable", async () => {
  const root = await mkdtemp(join(tmpdir(), "extension-status-"));
  try {
    const rows = [];
    for (const [dir, pst] of [
      ["older", "^0.6.7"],
      ["newer", "^0.6.8"],
    ] as const) {
      const raw = { publisher: "alice", version: "1.0.0", main: "extension.ts", name: dir, engines: { pst } };
      await Bun.write(join(root, dir, "package.json"), JSON.stringify(raw));
      await Bun.write(join(root, dir, raw.main), "export default {}");
      rows.push(await readExtensionStatus(root, { dir, version: raw.version, manifest: raw }, [], []));
    }
    expect(rows[0]).toMatchObject({ action: "Review", reason: expect.stringContaining("0.6.8") });
    expect(rows[1]?.action).toBe("Publish");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
