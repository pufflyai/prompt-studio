import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveExtensionPreview } from "./isolated-extension-preview";

test("the extension watcher uses the mounted checkout and binds external sources separately", () => {
  const temp = mkdtempSync(join(tmpdir(), "extension-preview-"));
  try {
    const repo = join(temp, "project");
    const local = join(repo, "extensions", "sample");
    const external = join(temp, "project-extra");
    for (const dir of [local, external]) {
      mkdirSync(dir, { recursive: true });
      writeFileSync(join(dir, "package.json"), JSON.stringify({ name: "notes" }));
    }
    expect(resolveExtensionPreview(repo, "/checkout", local)).toEqual({
      name: "notes",
      path: "/checkout/extensions/sample",
    });
    const outside = resolveExtensionPreview(repo, "/checkout", external);
    expect(outside.mount?.target).toBe(outside.path);
    expect(outside.mount?.source).toBe(realpathSync(external));
    expect(outside.name).toBe("notes");
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});
