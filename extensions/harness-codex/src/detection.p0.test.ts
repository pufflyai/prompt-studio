import { expect, test } from "bun:test";
import type { HarnessContext } from "@pstdio/sdk/extensions";
import { detectCodex } from "./detection";

const probe = async (stdout: string, stderr = "", exitCode = 0) => {
  const run = async () => ({ stdout, stderr, exitCode });
  const context: HarnessContext = {
    extensionId: "fixture",
    name: "fixture",
    ...{
      targetFiles: {
        readText: async () => {
          throw new Error("Unexpected targetFiles.readText in harness fixture");
        },
      },
    },
    net: { findFreePort: async () => 0 },
    state: { get: async () => undefined, set: async () => {}, delete: async () => {} },
    connections: {
      ...{
        oauthStatus: async () => {
          throw new Error("No fixture connection");
        },
        callTool: async () => {
          throw new Error("No fixture connection");
        },
      },
      request: async () => {
        throw new Error("No fixture connection");
      },
      stream: async function* () {
        yield { type: "end" } as const;
      },
    },
    process: {
      ...{
        spawn: () => {
          throw new Error("Unexpected process.spawn in harness fixture");
        },
      },
      run,
      runOrThrow: run,
      spawnDetached: async () => ({ pid: 0 }),
    },
    logger: { warn: () => {}, info: () => {}, error: () => {} },
  };
  return detectCodex(context);
};

test("accepts the CLI version on stdout or stderr", async () => {
  for (const [stdout, stderr] of [
    ["codex-cli 0.160.1\n", ""],
    ["", "codex-cli 0.160.1\n"],
    ["\u001b[32mcodex-cli 0.160.1\u001b[0m\n", ""],
    ["", "\u001b[32mcodex-cli 0.160.1\u001b[0m\n"],
  ]) {
    expect(await probe(stdout, stderr)).toMatchObject({ available: true, version: "codex-cli 0.160.1" });
  }
});

for (const output of ["", "login required", "command not found"]) {
  test(`rejects a successful exit without a valid version: ${JSON.stringify(output)}`, async () => {
    expect(await probe(output)).toEqual({ available: false, reason: expect.stringMatching(/\S/) });
  });
}

test("rejects a failed command even when it prints a version", async () => {
  expect(await probe("codex-cli 0.160.1", "", 1)).toEqual({ available: false, reason: expect.stringMatching(/\S/) });
});

test("accepts Codex 0.157.0 and every newer release", async () => {
  for (const version of ["codex-cli 0.157.0", "codex-cli 0.162.0", "codex-cli 0.200.3", "codex-cli 1.0.0"]) {
    expect(await probe(version)).toMatchObject({ available: true, version });
  }
});

test("rejects Codex releases older than 0.157.0 and names both versions", async () => {
  const result = await probe("codex-cli 0.156.1");
  // The reason names the version found and the version required.
  expect(result).toMatchObject({
    available: false,
    version: "codex-cli 0.156.1",
    reason: expect.stringMatching(/^(?=.*0\.156\.1)(?=.*0\.157\.0)/),
  });
});
