import { expect, test } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handler } from "./export";

test("export writes a ZIP into the chosen output folder and prints its path", async () => {
  const root = await mkdtemp(join(tmpdir(), "cli-extension-export-"));
  const log = console.log;
  const output: string[] = [];
  try {
    await writeFile(
      join(root, "package.json"),
      JSON.stringify({
        publisher: "test",
        name: "tool",
        version: "1.0.0",
        main: "extension.ts",
        engines: { pstdio: "^0.2.0" },
      }),
    );
    await writeFile(join(root, "extension.ts"), "export default {};");
    console.log = (value) => output.push(String(value));
    await handler({ _: [], $0: "pst", folder: root, "out-dir": join(root, "exports") });
    const path = join(root, "exports/test.tool-1.0.0.zip");
    expect(output).toEqual([path]);
    expect(Array.from((await readFile(path)).subarray(0, 4))).toEqual([80, 75, 3, 4]);
  } finally {
    console.log = log;
    await rm(root, { recursive: true, force: true });
  }
});
