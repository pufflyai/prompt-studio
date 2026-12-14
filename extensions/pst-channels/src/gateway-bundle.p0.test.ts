import { expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { CommandContext } from "@pstdio/sdk/extensions";
import { gatewayStream } from "./gateway-protocol";

test("the bundled Channels entry starts its gateway without installed dependencies", async () => {
  const root = await mkdtemp(join(tmpdir(), "channels-gateway-"));
  try {
    const entrypoint = join(root, "entry.ts");
    const extension = fileURLToPath(new URL("../extension.ts", import.meta.url));
    const gateway = fileURLToPath(new URL("./gateway-process.ts", import.meta.url));
    await Bun.write(
      entrypoint,
      `export { default } from ${JSON.stringify(extension)}; export { runGateway } from ${JSON.stringify(gateway)};`,
    );
    const bundle = await Bun.build({ entrypoints: [entrypoint], target: "bun", outdir: join(root, "dist") });
    const [entry] = bundle.outputs;
    const { runGateway }: typeof import("./gateway-process") = await import(entry.path);
    const launches: { exitCode: number; frames: unknown[] }[] = [];
    const afterLaunch = new Error("Gateway launch captured");
    const context = {
      process: {
        spawn({ command, env }: Parameters<CommandContext["process"]["spawn"]>[0]) {
          const child = Bun.spawnSync({
            cmd: command,
            cwd: root,
            env,
            stdin: "ignore",
            stdout: "pipe",
            stderr: "pipe",
          });
          launches.push({ exitCode: child.exitCode, frames: [...gatewayStream()(child.stdout)] });
          throw afterLaunch;
        },
      },
    } as unknown as CommandContext;

    await expect(
      runGateway(
        context,
        {
          schema: 1,
          teamId: "T123",
          deviceId: "device",
          workspaceId: "workspace",
          desired: true,
          generation: 1,
          health: "starting",
          runId: null,
        },
        root,
        async () => undefined,
      ),
    ).rejects.toBe(afterLaunch);

    expect(launches).toEqual([
      { exitCode: 1, frames: [{ version: 1, generation: 1, teamId: "T123", health: "credential_unavailable" }] },
    ]);
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});
