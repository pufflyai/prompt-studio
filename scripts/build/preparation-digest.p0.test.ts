import { expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { preparationDigest } from "./preparation-digest";

test("only changes to the preparation workers and their dependencies invalidate installed source bundles", async () => {
  const root = mkdtempSync(join(tmpdir(), "pstdio-build-"));
  const runtime = join(root, "runtime.ts");
  const api = join(root, "api.ts");
  const plugin = join(root, "plugin.ts");
  const key = () => preparationDigest([runtime, api], root);
  try {
    writeFileSync(runtime, 'import "./plugin";');
    writeFileSync(api, 'console.log("api");');
    writeFileSync(plugin, 'console.log("plugin");');
    const before = await key();
    writeFileSync(join(root, "dashboard.ts"), 'console.log("new UI");');
    expect(await key()).toBe(before);
    writeFileSync(plugin, 'console.log("new plugin");');
    const changed = await key();
    expect(changed).not.toBe(before);
    writeFileSync(api, 'console.log("new api");');
    expect(await key()).not.toBe(changed);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
