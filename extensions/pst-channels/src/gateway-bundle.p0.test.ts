import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gatewayStream } from "./gateway-protocol";

test("the bundled Channels entry starts its gateway without installed dependencies", async () => {
  const root = await mkdtemp(join(tmpdir(), "channels-gateway-"));
  try {
    const bundle = await Bun.build({
      entrypoints: [fileURLToPath(new URL("../extension.ts", import.meta.url))],
      target: "bun",
      outdir: root,
    });
    const [entry] = bundle.outputs;
    const child = Bun.spawnSync({
      cmd: [process.execPath, "--no-env-file", "--no-install", entry.path, "--channels-gateway", "T123", "1"],
      cwd: root,
      env: {},
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });

    expect([...gatewayStream()(child.stdout)]).toEqual([
      { version: 1, generation: 1, teamId: "T123", health: "credential_unavailable" },
    ]);
    expect(child.exitCode).toBe(1);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
