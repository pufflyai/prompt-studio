import { expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openAppDatabase } from "./open-app-database";

test("the legacy worker refuses to open when the SQLite app is selected", async () => {
  const home = await mkdtemp(join(tmpdir(), "pstdio-provider-"));
  const previous = process.env.PSTDIO_EXPERIMENTAL_SQLITE;
  try {
    process.env.PSTDIO_EXPERIMENTAL_SQLITE = "1";
    await expect(openAppDatabase(join(home, "pstdio.db"))).rejects.toThrow("legacy app database is disabled");
    expect(await readdir(home)).toEqual([]);
  } finally {
    if (previous === undefined) delete process.env.PSTDIO_EXPERIMENTAL_SQLITE;
    else process.env.PSTDIO_EXPERIMENTAL_SQLITE = previous;
    await rm(home, { recursive: true, force: true });
  }
});
