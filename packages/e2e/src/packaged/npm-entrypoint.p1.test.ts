import { expect, test } from "bun:test";
import { join } from "node:path";

test("declares pst as an npm binary alias", () => {
  const packageJson = require(join(import.meta.dirname, "../../../pstdio/package.json"));
  expect(packageJson.bin.pst).toBe(packageJson.bin.pstdio);
});
