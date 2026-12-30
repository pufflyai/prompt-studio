import { expect, test } from "bun:test";
import { createMemoryStorage, makeCommandContext } from "@pstdio/sdk/testing";
import { linkPreview, openPreviewLink, resolvePreviews } from "./previews";

const address = (deadline: number, host = "https://cloud.example.test/accounts") =>
  `${host}/v1/preview/11111111-1111-4111-8111-111111111111/web/${deadline}/${"a".repeat(43)}`;
const live = address(Date.now() + 3_600_000);
const ended = address(Date.now() - 1000);
const helperUrl = "https://preview.example.test/.pc/open?token=secret";

const preview = (id: string) => ({
  type: "preview",
  id,
  extensionId: "pstdio.cloud-control",
  projectId: "project",
  label: "Sign-in demo",
});
const context = (resource?: ReturnType<typeof preview>) =>
  makeCommandContext({
    projectId: "project",
    params: {},
    storage: createMemoryStorage(),
    overrides: { extensionId: "pstdio.cloud-control", resource },
  });

test("a linked preview opens its web address until it ends", async () => {
  const resolved = await resolvePreviews.run(context(), { resources: [live, ended, helperUrl].map(preview) });
  expect(resolved.map(({ resource, target }) => [resource.id, resource.label, resource.metadata, target])).toEqual([
    [live, "Sign-in demo", { liveStatus: true }, { kind: "href", href: live }],
    [ended, "Sign-in demo", { liveStatus: false }, undefined],
  ]);
  expect(await openPreviewLink.run(context(preview(live)), {})).toEqual({ kind: "href", href: live });
  expect(await openPreviewLink.run(context(preview(ended)), {})).toBeNull();
});

test("previews link to a ticket or the calling session without replacing a saved link", async () => {
  const ctx = context();
  const session = { type: "session", id: "session", extensionId: "pstdio", projectId: "project" };
  const ticket = { type: "ticket", id: "tk", extensionId: "pstdio.planner", projectId: "project" };
  const links = async (resource: typeof session) =>
    (await ctx.resources.queryAnchors({ resource })).items.map(({ target }) => [target.id, target.label, target.role]);

  await linkPreview.run(ctx, { url: live, name: "Sign-in demo", sessionId: "session" });
  expect(await links(session)).toEqual([[live, "Sign-in demo", "context"]]);

  await ctx.resources.addAnchors(ticket, [{ ...preview(live), role: "result" }]);
  await linkPreview.run(ctx, { url: live, name: "Other", from: ticket, sessionId: "session" });
  expect(await links(ticket)).toEqual([[live, "Sign-in demo", "result"]]);

  await expect(linkPreview.run(ctx, { url: live })).rejects.toThrow("--from");
  await expect(linkPreview.run(ctx, { url: live, from: { ...ticket, projectId: "other" } })).rejects.toThrow(
    "this project",
  );
});

test("only live signed-in preview addresses can be linked", async () => {
  const from = { type: "ticket", id: "tk", extensionId: "pstdio.planner", projectId: "project" };
  const link = (url: string) => linkPreview.run(context(), { url, from });
  // A helper URL carries a login token, so it must never be saved.
  for (const url of [
    helperUrl,
    `${live}?token=secret`,
    `${live}#secret`,
    address(Date.now() + 1000, "http://cloud.test"),
  ])
    await expect(link(url)).rejects.toThrow("signed-in URL");
  await expect(link(ended)).rejects.toThrow("has ended");
});
