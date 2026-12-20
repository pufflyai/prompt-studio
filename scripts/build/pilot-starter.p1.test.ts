import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readExtensionPackage } from "pst-extensions/distribution";
import { packPilotStarter } from "./pilot-starter";

test("the native pilot carries its own SDK in the frozen source without repinning the checkout", async () => {
  const root = await mkdtemp(join(tmpdir(), "pst-starter-test-"));
  const path = join(root, "starter");
  try {
    await Bun.write(join(root, "packages/sdk/.publish/package.json"), JSON.stringify({
      name: "@pstdio/sdk", version: "1.0.0",
    }));
    const manifest = JSON.stringify({
      name: "starter", publisher: "pstdio", version: "1.0.0", main: "./extension.ts",
      engines: { pstdio: "^0.7.0" }, dependencies: { "@pstdio/sdk": "0.5.0" },
    });
    await Bun.write(join(path, "package.json"), manifest);
    await Bun.write(join(path, "extension.ts"), "export default {};");
    const packed = await packPilotStarter(root, path);
    const { files } = await readExtensionPackage(packed.bytes);
    const dependency = "file:./pilot-sdk.tar.gz";
    expect(await files.get("package.json")!.json()).toMatchObject({
      dependencies: { "@pstdio/sdk": dependency }, overrides: { "@pstdio/sdk": dependency },
    });
    expect(files.get("pilot-sdk.tar.gz")!.size).toBeGreaterThan(0);
    expect(await files.get("bun.lock")!.text()).toContain("pilot-sdk.tar.gz");
    expect(await Bun.file(join(path, "package.json")).text()).toBe(manifest);
    expect(await Bun.file(join(path, "bun.lock")).exists()).toBe(false);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
