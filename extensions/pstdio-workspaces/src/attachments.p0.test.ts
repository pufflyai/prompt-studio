import { expect, test } from "bun:test";
import type { ExtensionContextBase, NavigationTarget, ResourceRef, WorkspaceAttachment } from "@pstdio/sdk/extensions";
import { attachmentDetailsView, attachmentsView } from "./attachments";
import { workspacePages } from "./refs";

const linked: ResourceRef = { type: "report", id: "report-1", extensionId: "example.review", projectId: "project" };
const attachment: WorkspaceAttachment = {
  id: "test-output",
  label: "Test output",
  kind: "scratch",
  ownerId: "example.review",
};
const args = {
  renderer: { rendererId: "related-resources" },
  row: {
    id: "workspace:test-output",
    title: attachment.label,
    attributes: {},
    resource: {
      type: "workspace-attachment",
      id: "workspace:test-output",
      extensionId: "pstdio.workspaces",
      projectId: "project",
    },
  },
};

const activation = async (item: WorkspaceAttachment, linkedTarget?: NavigationTarget) => {
  const targets: NavigationTarget[] = [];
  const ctx = {
    project: { id: "project" },
    workspaces: { attachments: { list: async () => [item] } },
    resources: {
      resolveOpenings: async (resources: ResourceRef[]) => {
        expect(resources).toEqual([linked]);
        return [{ resource: linked, target: linkedTarget }];
      },
    },
    navigation: { open: (target: NavigationTarget) => targets.push(target) },
  } as unknown as ExtensionContextBase;
  await attachmentsView.body.onRowActivate?.(ctx, args);
  return targets;
};

test("defaults unplaced related resources to Side and respects the opener's placement settings", async () => {
  const target: NavigationTarget = {
    kind: "page",
    page: { kind: "page", id: "report", extensionId: "example.review" },
    resource: linked,
  };
  expect(await activation({ ...attachment, resource: linked }, target)).toEqual([{ ...target, region: "side" }]);
  const inMain = { ...target, region: "main" as const };
  expect(await activation({ ...attachment, resource: linked }, inMain)).toEqual([inMain]);
  const resourceFree = { ...target, resource: undefined };
  expect(await activation({ ...attachment, resource: linked }, resourceFree)).toEqual([resourceFree]);
  const singleton: NavigationTarget = {
    kind: "panel",
    panel: { kind: "placement", id: "report", extensionId: "example.review" },
    resource: linked,
  };
  expect(await activation({ ...attachment, resource: linked }, singleton)).toEqual([{ ...singleton, region: "side" }]);
});

test("opens details for scratch and for a resource whose link is unavailable", async () => {
  const [scratch] = await activation(attachment);
  const [unavailable] = await activation({ ...attachment, resource: linked });
  const expected: NavigationTarget = {
    kind: "page",
    page: workspacePages.attachmentDetails,
    region: "side",
    open: "preview",
    resource: {
      ...args.row.resource,
      label: attachment.label,
      icon: "folder",
    },
  };
  expect(scratch).toEqual(expected);
  expect(unavailable).toEqual(expected);
});

test("details show an unavailable linked resource without a dead link", async () => {
  const ctx = {
    workspaces: { attachments: { list: async () => [{ ...attachment, resource: linked }] } },
    resources: { resolveOpenings: async () => [{ resource: linked }] },
  } as unknown as ExtensionContextBase;
  const details = await attachmentDetailsView.body.query(ctx, {
    renderer: { ...args.renderer, resource: args.row.resource },
  });
  expect(details.params?.find((field) => field.id === "linked")).toMatchObject({
    type: "readOnly",
    value: "Unavailable",
  });
  await expect(
    attachmentDetailsView.body.onValueChange?.(ctx, {
      renderer: { ...args.renderer, resource: args.row.resource },
      controlId: "linked",
      value: "open",
      values: {},
    }),
  ).rejects.toThrow("This linked resource is no longer available.");
});
