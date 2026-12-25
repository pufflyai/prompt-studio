import { expect, test } from "bun:test";
import type { CommandContext } from "@pstdio/sdk/extensions";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { readOverview } from "./overview";
import type { SavedSample } from "./quota-history";
import { quotaStorage } from "./quota-storage.test-fixture";

test("imports earlier quota history from Sessions once and never asks Home", async () => {
  const storage = quotaStorage();
  const history: SavedSample = {
    kind: "quota-sample",
    providerId: "harness-codex",
    limitId: "weekly",
    resetsAt: null,
    at: new Date().toISOString(),
    usedPercent: 40,
  };
  const calls: string[] = [];
  const execute = (async (command: { extensionId: string }) => {
    calls.push(command.extensionId);
    return { ok: true, status: "success", value: [history] } as const;
  }) as CommandContext["commands"]["execute"];
  const context = makeCommandContext({ storage, params: {}, overrides: { commands: { execute } } });

  await readOverview(context);
  await readOverview(context);

  expect(calls).toEqual(["pstdio.session-browser"]);
  const saved = (await storage.records.query({ kind: "quota", limit: 100 })).rows
    .map(({ value }) => value)
    .filter((value) => value && typeof value === "object" && "kind" in value && value.kind === "quota-sample");
  expect(saved).toEqual([{ ...history }]);
});
