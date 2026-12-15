import { expect, test } from "bun:test";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { inboxIndexes, readBinding } from "./inbound-store";
import { channelIndexes, readConnection, readDestination, writeConnection, writeDestination } from "./store";
import { chooseTarget, targetOptions } from "./target-options";

const setup = async () => {
  const storage = createMemoryStorage({ indexes: [...channelIndexes, ...inboxIndexes] });
  const base = makeCommandContext({ storage, params: {} });
  const connection = {
    schema: 1 as const,
    teamId: "T123",
    inboundAppId: "A123",
    workspaceId: "workspace",
    deviceId: "device",
    desired: true,
    generation: 1,
    health: "verified" as const,
    runId: "run",
  };
  await writeConnection(storage, (await readConnection(storage)).record, connection);
  await writeDestination(storage, (await readDestination(storage, "default")).record, {
    schema: 1,
    alias: "default",
    teamId: "T123",
    channelId: "C123",
  });
  const ctx = makeCommandContext({
    storage,
    params: {},
    overrides: {
      projectId: "project",
      invocation: {
        ...base.invocation,
        authority: {
          version: 1,
          deviceId: "device",
          projectId: "project",
          subject: { kind: "human", principalId: "owner" },
        },
      },
      account: { projectSyncStatus: async () => ({ state: "local", offlineReady: true }) },
      sessions: {
        ...base.sessions,
        submissions: { ...base.sessions.submissions },
        query: async () => ({
          items: [
            { id: "saved", workspaceId: "workspace", title: "Existing", agent: "codex" },
            { id: "other", workspaceId: "different", title: "Other", agent: "codex" },
          ] as never,
          nextCursor: null,
        }),
      },
      extensions: {
        list: async () =>
          ({
            extensions: [
              { extensionId: "pstdio.harness-codex", enabled: true, status: "loaded" },
              { extensionId: "pstdio.agents", enabled: false, status: "disabled" },
            ],
          }) as never,
        install: async () => {},
      },
    },
  });
  return { ctx, storage };
};
test("targets offer active project sessions and installed harnesses, exclude disabled Supervisor, and fence stale selections", async () => {
  const { ctx, storage } = await setup();
  const choices = await targetOptions.run(ctx, {});
  expect(choices.map((c) => c.label).join(" ")).toContain("New session");
  expect(choices.map((c) => c.label).join(" ")).toContain("Existing");
  expect(choices.map((c) => c.label).join(" ")).not.toMatch(/Other|Supervisor/);
  const input = {
    target: choices.find((c) => c.label.includes("New session"))!.id,
    allow: "https://app.slack.com/team/U123",
    respond: "mentions" as const,
  };
  await chooseTarget.run(ctx, input);
  expect((await readBinding(storage, "C123")).value).toMatchObject({
    enabled: true,
    mentionsOnly: true,
    senderIds: ["U123"],
    harness: { harnessId: "pstdio.harness-codex.harness.codex" },
  });
  await expect(chooseTarget.run(ctx, input)).rejects.toThrow("changed");
  const off = (await targetOptions.run(ctx, {})).find((c) => c.label.includes("Off"))!;
  await chooseTarget.run(ctx, { target: off.id });
  expect((await readBinding(storage, "C123")).value?.enabled).toBe(false);
});

test("the owner sees Supervisor only for an enabled profile and must explicitly link the first member", async () => {
  const { ctx } = await setup();
  const available = await ctx.extensions!.list();
  available.extensions[1]!.enabled = true;
  available.extensions[1]!.status = "loaded";
  ctx.extensions!.list = async () => available;
  let enabled = false;
  ctx.commands.execute = (async () => ({
    ok: true,
    status: "success",
    value: { items: [{ enabled, id: "project-agent" }] },
  })) as typeof ctx.commands.execute;
  expect((await targetOptions.run(ctx, {})).some((c) => c.label === "Supervisor")).toBe(false);
  enabled = true;
  const target = (await targetOptions.run(ctx, {})).find((c) => c.label === "Supervisor")!;
  await expect(chooseTarget.run(ctx, { target: target.id })).rejects.toThrow("profile link");
  await expect(
    chooseTarget.run(ctx, { target: target.id, allow: "https://slack.com.example.org/team/U123" }),
  ).rejects.toThrow("member IDs");
});
test("editing only allowed members preserves thread follow-ups", async () => {
  const { ctx, storage } = await setup();
  const target = async () => (await targetOptions.run(ctx, {})).find((c) => c.label.includes("New session"))!.id;
  await chooseTarget.run(ctx, { target: await target(), allow: "U123", respond: "threads" });
  await chooseTarget.run(ctx, { target: await target(), allow: "U456" });
  const { value } = await readBinding(storage, "C123");
  expect(value?.senderIds).toEqual(["U456"]);
  expect(value?.mentionsOnly).toBeFalsy();
});
