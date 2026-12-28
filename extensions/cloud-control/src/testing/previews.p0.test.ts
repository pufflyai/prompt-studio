import { expect, test } from "bun:test";
import { makeCommandContext } from "@pstdio/sdk/testing";
import { runnerKey } from "./cloud-runner";
import { linkPreview, openPreviewResource, previewResources, resolvePreviews } from "./previews";
import { createRunStorage } from "./run-storage-fixture";
import type { RunRecord } from "./runs";

const session = { type: "session", id: "session", extensionId: "pstdio", projectId: "project" };
const preview = (id: string) => ({
  type: "preview",
  id,
  extensionId: "pstdio.cloud-control",
  projectId: "project",
});

async function fixture() {
  const storage = createRunStorage();
  const save = async (runId: string, changes: Partial<RunRecord> = {}) => {
    await storage.set(`run:${runId}`, {
      runId,
      environmentId: `workspace-${runId}`,
      requestId: runId,
      conversationId: runId,
      command: "make serve",
      root: "/repo",
      startedAt: new Date().toISOString(),
      timeoutSeconds: 3600,
      kind: "preview",
      name: `Preview ${runId}`,
      ...changes,
    });
    await storage.set(runnerKey(runId), { account: "a".repeat(43) });
  };
  await save("live");
  await save("stopped", {
    summary: {
      runId: "stopped",
      environmentId: "workspace-stopped",
      status: "canceled",
      exitCode: null,
      durationMs: 1,
      logPath: null,
      tail: "",
    },
  });
  await save("expired", { startedAt: "2026-01-01T00:00:00Z" });
  await save("tests", { kind: undefined, name: undefined });
  const context = (resource?: ReturnType<typeof preview>) =>
    makeCommandContext({
      projectId: "project",
      params: {},
      storage,
      overrides: { extensionId: "pstdio.cloud-control", resource },
    });
  return { context, ctx: context() };
}

test("linked previews open their Cloud workspace while they run", async () => {
  const { context, ctx } = await fixture();
  const resolved = await resolvePreviews.run(ctx, {
    resources: ["live", "stopped", "expired", "tests", "missing"].map(preview),
  });
  expect(resolved.map(({ resource, target }) => [resource.id, resource.label, Boolean(target)])).toEqual([
    ["live", "Preview live", true],
    ["stopped", "Preview stopped", false],
    ["expired", "Preview expired", false],
  ]);
  const machine = {
    type: "deployed-machine",
    id: `cloud.${"a".repeat(43)}.workspace-live`,
    metadata: { projectPreview: true, canStop: true },
  };
  expect(resolved[0]?.target).toMatchObject({ kind: "page", page: { id: "deployed-machine" }, resource: machine });
  expect(await openPreviewResource.run(context(preview("live")), {})).toMatchObject({ resource: machine });
  expect(await openPreviewResource.run(context(preview("stopped")), {})).toBeNull();
});

test("the link picker finds running previews by name", async () => {
  const { ctx } = await fixture();
  const query = async (text: string) =>
    (
      await previewResources.query(ctx, {
        providerId: "previews",
        query: text,
        limit: 20,
        renderer: { rendererId: "search" },
      })
    ).items.map(({ id }) => id);
  expect(await query("")).toEqual(["live"]);
  expect(await query("PREVIEW li")).toEqual(["live"]);
  expect(await query("other")).toEqual([]);
});

test("previews link to a ticket or the calling session without replacing a saved role", async () => {
  const { ctx } = await fixture();
  const ticket = { type: "ticket", id: "tk", extensionId: "pstdio.planner", projectId: "project" };
  const links = async (resource: typeof session) =>
    (await ctx.resources.queryAnchors({ resource })).items.map(({ target }) => [target.id, target.role]);

  await linkPreview.run(ctx, { workspaceId: "workspace-live", sessionId: "session" });
  expect(await links(session)).toEqual([["live", "context"]]);

  await ctx.resources.addAnchors(ticket, [{ ...preview("live"), role: "result" }]);
  await linkPreview.run(ctx, { runId: "live", from: ticket, sessionId: "session" });
  expect(await links(ticket)).toEqual([["live", "result"]]);

  await expect(linkPreview.run(ctx, { runId: "tests", from: ticket })).rejects.toThrow("Unknown preview");
  await expect(linkPreview.run(ctx, { runId: "live" })).rejects.toThrow("--from");
  await expect(linkPreview.run(ctx, { runId: "live", from: { ...ticket, projectId: "other" } })).rejects.toThrow(
    "this project",
  );
});
