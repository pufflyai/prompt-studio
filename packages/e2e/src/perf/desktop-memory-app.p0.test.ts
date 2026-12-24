import { expect, test } from "bun:test";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { memoryEnvironment } from "./desktop-memory-app";

test("the packaged desktop workload uses one dedicated SQLite home for each launch", () => {
  const root = join(tmpdir(), "desktop-workload");
  const home = join(root, "sqlite-home");
  const env = memoryEnvironment(root);
  expect(env.HOME).toBe(root);
  expect(env.PSTDIO_HOME).toBe(home);
  expect(env.PSTDIO_DB_PATH).toBe(join(home, "pstdio.db"));
  expect(env.PSTDIO_STORAGE_PATH).toBe(join(home, "storage"));
  expect(env.PSTDIO_ACCOUNT_FILE).toBe(join(home, "native-account.json"));
});
