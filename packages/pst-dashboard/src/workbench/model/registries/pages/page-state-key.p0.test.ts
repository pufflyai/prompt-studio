import { expect, test } from "bun:test";
import { defaultPageResourceCodec } from "pst-api-contracts";
import type { WorkbenchPageContribution } from "./page-registry-types";
import { pageStateKey, pageStateOwnerKey } from "./page-state-key";

test("a page's state follows its document across section changes", () => {
  const page: WorkbenchPageContribution = {
    id: "file",
    ref: { kind: "page", extensionId: "test", id: "file" },
    path: "file",
    modeId: "project",
    resource: { kinds: [{ kind: "resource-kind", id: "workspace" }] },
    document: { metadataKey: "file" },
    view: { kind: "view", id: "file" },
  };
  const resource = { type: "workspace", id: "one", metadata: { file: "a.ts" } };
  const owner = pageStateOwnerKey(page, resource, defaultPageResourceCodec);
  const other = pageStateOwnerKey(page, { ...resource, metadata: { file: "b.ts" } }, defaultPageResourceCodec);
  expect(owner).toBe('file|["pstdio://extension-resource/workspace/one","a.ts"]');
  expect(defaultPageResourceCodec.toUri(resource)).toBe("pst://extension-resource/workspace/one");
  expect(owner).not.toBe(other);
  for (const section of ["one", "two"]) {
    const key = pageStateKey(
      page,
      { page: page.ref, resource, section: { anchors: [{ id: section, heading: section }] } },
      defaultPageResourceCodec,
    );
    expect(key).toBe(owner);
  }
});
