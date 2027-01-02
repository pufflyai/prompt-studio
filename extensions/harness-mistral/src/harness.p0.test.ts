import { expect, test } from "bun:test";
import type { HarnessContext } from "@pstdio/sdk/extensions";
import { createMistralHarness } from "./harness";

test("Vibe detects its own ACP executable and rejects partial IDs before opening history", async () => {
  const calls: string[][] = [];
  const ctx = {
    process: {
      run: async ({ command }: { command: string[] }) => {
        calls.push(command);
        return { exitCode: 0, stdout: "3.2.10" };
      },
    },
  } as unknown as HarnessContext;
  const harness = createMistralHarness();
  expect(await harness.detect(ctx)).toMatchObject({ available: true, version: "3.2.10" });
  expect(calls).toEqual([["vibe-acp", "--version"]]);
  await expect(harness.getMessages(ctx, { cwd: "/repo", agentSessionId: "partial" })).rejects.toThrow("UUID");
});
