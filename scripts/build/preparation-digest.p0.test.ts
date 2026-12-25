import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { preparationDigest, preparationEntries } from "./preparation-digest";

test("installed code follows source validators, compilers and their dependencies across installer updates", async () => {
  const root = mkdtempSync(join(tmpdir(), "pstdio-build-"));
  const { workers, compilers } = preparationEntries(root);
  const [api, runtime] = compilers;
  const [installer] = workers;
  const plugin = join(dirname(runtime), "plugin.ts");
  const key = () => preparationDigest(compilers, root);
  try {
    mkdirSync(dirname(api), { recursive: true });
    mkdirSync(dirname(runtime), { recursive: true });
    expect(workers).toContain(runtime);
    writeFileSync(installer, 'import "./source-preparation-tasks";');
    writeFileSync(runtime, 'import "./plugin";');
    writeFileSync(api, 'console.log("api");');
    writeFileSync(plugin, 'console.log("plugin");');
    const before = await key();
    const previousWorker = await preparationDigest(workers, root);
    writeFileSync(installer, 'import "./source-preparation-tasks"; console.log("new checkout");');
    expect(await preparationDigest(workers, root)).not.toBe(previousWorker);
    expect(await key()).toBe(before);
    writeFileSync(join(root, "dashboard.ts"), 'console.log("new UI");');
    expect(await key()).toBe(before);
    writeFileSync(plugin, 'console.log("new plugin");');
    const changed = await key();
    expect(changed).not.toBe(before);
    writeFileSync(api, 'console.log("new api");');
    const validation = await key();
    expect(validation).not.toBe(changed);
    writeFileSync(runtime, 'import "./plugin"; console.log("new compiler");');
    expect(await key()).not.toBe(validation);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
