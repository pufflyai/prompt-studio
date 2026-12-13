import { expect, test } from "bun:test";
import type { ExtensionContextBase, NavigationTarget, ResourceRef, WorkspaceAttachment } from "@pstdio/sdk/extensions";
import { attachmentsView } from "./attachments";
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

test("opens the related resource when the owner provides a valid target", async () => {
  const target: NavigationTarget = {
    kind: "page",
    page: { kind: "page", id: "report", extensionId: "example.review" },
    resource: linked,
  };
  expect(await activation({ ...attachment, resource: linked }, target)).toEqual([target]);
});

test("opens details for scratch and for a resource whose link is unavailable", async () => {
  const [scratch] = await activation(attachment);
  const [unavailable] = await activation({ ...attachment, resource: linked });
  const expected: NavigationTarget = {
    kind: "page",
    page: workspacePages.attachmentDetails,
    region: "side",
    resource: {
      ...args.row.resource,
      label: attachment.label,
      icon: "folder",
    },
  };
  expect(scratch).toEqual(expected);
  expect(unavailable).toEqual(expected);
});
