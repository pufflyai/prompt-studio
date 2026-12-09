import { afterEach, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EXTENSION_API_VERSION } from "pstdio-api-contracts/extension-kernel";
import { inspectRevisionInputsAsync, preparationFailure } from "./prepare-revision";

const roots: string[] = [];
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

const extensionFolder = () => {
  const source = mkdtempSync(join(tmpdir(), "prepare-revision-"));
  roots.push(source);
  const engines = { pstdio: `^${EXTENSION_API_VERSION}` };
  writeFileSync(
    join(source, "package.json"),
    JSON.stringify({ name: "prepared", publisher: "test", version: "1.0.0", main: "./extension.ts", engines }),
  );
  writeFileSync(join(source, "extension.ts"), "export default {};");
  return source;
};

test("a preparation failure after the folder changed is reported as the change", async () => {
  const source = extensionFolder();
  const { id } = await inspectRevisionInputsAsync(source);
  const failure = new Error("Could not bundle extension.ts");
  expect(await preparationFailure(failure, source, id)).toBe(failure);

  writeFileSync(join(source, "extension.ts"), 'import "./added";\nexport default {};');
  const changed = await preparationFailure(failure, source, id);
  expect(changed).not.toBe(failure);
  expect(changed).toMatchObject({ cause: failure });
});
