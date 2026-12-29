import { expect, test } from "bun:test";
import { defaultPageResourceCodec } from "./page-resource-codec";
import {
  type PageUrlDefinition,
  parsePageUrl,
  parseWorkbenchPageUrl,
  serializePageUrl,
  serializeWorkbenchPageUrl,
} from "./page-url";

test("host Extensions and extension-owned pages keep distinct round-trip URLs", () => {
  const pages: PageUrlDefinition[] = [
    { id: "extensions", ref: { kind: "page", extensionId: "pstdio", id: "extensions" }, path: "extensions" },
    { id: "tools", ref: { kind: "page", extensionId: "acme.tools", id: "tools" }, path: "tools" },
    {
      id: "extension-detail",
      ref: { kind: "page", extensionId: "pstdio", id: "extension-detail" },
      path: "extensions/detail",
    },
  ];
  for (const [index, path] of ["extensions", "extensions/acme.tools/tools", "extensions/detail"].entries()) {
    const page = pages[index]!;
    const url = serializeWorkbenchPageUrl({
      projectId: "project-1",
      location: { page: page.ref },
      pages,
      resources: defaultPageResourceCodec,
    });
    expect(url).toBe(`/projects/project-1/${path}`);
    expect(parseWorkbenchPageUrl({ url, projectId: "project-1", pages, resources: defaultPageResourceCodec })).toEqual({
      pageId: page.id,
    });
  }
});

test("the selected tab of a page survives in its URL", () => {
  const page: PageUrlDefinition = {
    id: "cloud",
    ref: { kind: "page", extensionId: "acme.cloud", id: "cloud" },
    path: "cloud",
    params: { range: { type: "string" } },
  };
  const url = serializePageUrl({ projectId: "one", page, params: { range: "day" }, tab: "logs" });
  expect(url).toBe("/projects/one/extensions/acme.cloud/cloud?tab=logs&range=day");
  expect(parsePageUrl({ url, projectId: "one", pages: [page] })).toEqual({
    pageId: "cloud",
    params: { range: "day" },
    tab: "logs",
  });
});

test("a page of an older extension keeps its own param named tab", () => {
  const page: PageUrlDefinition = {
    id: "board",
    ref: { kind: "page", extensionId: "acme.board", id: "board" },
    path: "board",
    params: { tab: { type: "string" } },
  };
  const url = serializePageUrl({ projectId: "one", page, params: { tab: "open" }, tab: "ignored" });
  expect(url).toBe("/projects/one/extensions/acme.board/board?tab=open");
  expect(parsePageUrl({ url, projectId: "one", pages: [page] })).toEqual({ pageId: "board", params: { tab: "open" } });
});
