import { expect, test } from "bun:test";
import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("memory stores are independent SQLite databases and create no files or writer locks", () => {
  const root = mkdtempSync(join(tmpdir(), "records-memory-"));
  try {
    const script = `
      import { openStore } from ${JSON.stringify(new URL("./store.ts", import.meta.url).href)};
      const schema = { "test/item": {} };
      const first = openStore({ path: ":memory:", schema });
      let second;
      try {
        second = openStore({ path: ":memory:", schema });
        first.commit({ puts: [{ id: "test:one", kind: "test/item", val: { title: "First" },
          canon: null, stamps: {}, rev: 0, deleted: false, vdeleted: false }] });
        await first.durable();
        console.log(JSON.stringify({ path: first.path, first: first.count(), second: second.count() }));
      } finally { second?.close(); first.close(); }
    `;
    const result = Bun.spawnSync([process.execPath, "--eval", script], { cwd: root });
    expect(result.exitCode, result.stderr.toString()).toBe(0);
    expect(JSON.parse(result.stdout.toString())).toEqual({ path: ":memory:", first: 1, second: 0 });
    expect(readdirSync(root)).toEqual([]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
