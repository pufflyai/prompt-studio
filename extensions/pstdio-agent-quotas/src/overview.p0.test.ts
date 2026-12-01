import { expect, test } from "bun:test";
import type { CommandContext } from "@pstdio/sdk/extensions";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { readOverview } from "./overview";
import type { SavedSample } from "./quota-history";

test("imports quota history when Home becomes available after Sessions", async () => {
  const storage = createMemoryStorage();
  const history: SavedSample = {
    kind: "quota-sample",
    providerId: "harness-codex",
    limitId: "weekly",
    resetsAt: null,
    at: new Date().toISOString(),
    usedPercent: 40,
  };
  let homeEnabled = false;
  const calls: string[] = [];
  const execute = (async (command: { extensionId: string }) => {
    calls.push(command.extensionId);
    if (command.extensionId === "pstdio.session-browser") return { ok: true, status: "success", value: [] } as const;
    if (homeEnabled) return { ok: true, status: "success", value: [history] } as const;
    return { ok: false, status: "rejected", code: "command_not_found", reason: "Home is disabled" } as const;
  }) as CommandContext["commands"]["execute"];
  const context = makeCommandContext({ storage, params: {}, overrides: { commands: { execute } } });

  await readOverview(context);
  homeEnabled = true;
  await readOverview(context);
  await readOverview(context);

  expect(calls).toEqual(["pstdio.session-browser", "pstdio.home", "pstdio.home"]);
  const saved = (await storage.records.list())
    .map(({ value }) => value)
    .filter((value) => value && typeof value === "object" && "kind" in value && value.kind === "quota-sample");
  expect(saved).toEqual([{ ...history }]);
});
