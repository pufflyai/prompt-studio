import { expect, test } from "bun:test";
import { createHash } from "node:crypto";
import type { ExtensionProcessApi, ProcessHandle } from "@pstdio/sdk/extensions";
import { downloadVerifiedInstaller, findHermes, installHermes, readModel } from "./local-install";

const version = "Hermes Agent v1.0.0 (2026.9.24) · stable";
const runResult = (stdout: string, exitCode: number) => ({ stdout, stderr: "", exitCode });

test("finds a local launcher after setup even if this application's PATH has not refreshed", async () => {
  const commands: string[][] = [];
  const process = {
    run: async ({ command }: { command: string[] }) => {
      commands.push(command);
      return runResult(
        command[0] === "/Users/A Person/.local/bin/hermes" ? version : "",
        command[0] === "hermes" ? 127 : 0,
      );
    },
  };
  expect(await findHermes(process, "darwin", "/Users/A Person")).toEqual({
    executable: "/Users/A Person/.local/bin/hermes",
    version: "1.0.0",
  });
  expect(commands).toEqual([
    ["hermes", "--version"],
    ["/Users/A Person/.local/bin/hermes", "--version"],
  ]);
});

test("setup does not start the installer when Hermes already exists", async () => {
  const process = {
    run: async () => runResult(version, 0),
    spawn: () => {
      throw new Error("Setup tried to reinstall an existing Hermes Agent");
    },
  } satisfies Pick<ExtensionProcessApi, "run" | "spawn">;
  function unused(): never {
    throw new Error("Unexpected process operation");
  }
  expect(
    await installHermes({ ...process, runOrThrow: unused, spawnDetached: unused }, new AbortController().signal),
  ).toEqual({ executable: "hermes", version: "1.0.0" });
});

test("a model name shipped in the default config does not skip provider setup", async () => {
  const process = {
    run: async () => runResult("  Model:        anthropic/claude-opus-4.6\n  Providers:    none connected\n", 0),
  };
  expect(await readModel(process, "hermes")).toBeUndefined();
});

test("setup recognizes a configured native provider without reading credentials", async () => {
  const process = {
    run: async () => runResult("  Model:        qwen3\n  Providers:    Custom endpoint\n", 0),
  };
  expect(await readModel(process, "hermes")).toBe("qwen3");
});

test("uses the GitHub contents endpoint after the raw installer is rate-limited", async () => {
  const installer = "#!/bin/bash";
  const sha256 = createHash("sha256").update(installer).digest("hex");
  const commands: string[][] = [];
  const process = {
    spawn({ command }) {
      commands.push(command);
      const rateLimited = commands.length === 1;
      return {
        id: "download",
        started: Promise.resolve(),
        exited: Promise.resolve({ code: rateLimited ? 56 : 0, signal: null }),
        write: async () => {},
        end: async () => {},
        kill: async () => {},
        async *events() {
          yield {
            type: rateLimited ? "stderr" : "stdout",
            data: new TextEncoder().encode(rateLimited ? "HTTP 429" : installer),
          };
        },
      } satisfies ProcessHandle;
    },
  } satisfies Pick<ExtensionProcessApi, "spawn">;
  const signal = new AbortController().signal;
  const bytes = await downloadVerifiedInstaller(process, signal, "install.sh", sha256, "darwin");
  expect(new TextDecoder().decode(bytes)).toBe(installer);
  expect(commands.map((command) => new URL(command.at(-1)!).hostname)).toEqual([
    "raw.githubusercontent.com",
    "api.github.com",
  ]);
  expect(commands[1]).toContain("Accept: application/vnd.github.raw+json");
  await expect(downloadVerifiedInstaller(process, signal, "install.sh", "wrong", "darwin")).rejects.toThrow(
    "did not match the verified release",
  );
});
