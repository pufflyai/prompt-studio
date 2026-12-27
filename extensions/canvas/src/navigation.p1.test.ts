import { expect, test } from "bun:test";
import type { TreeNode } from "@pstdio/sdk/extensions";
import extension from "../extension";
import { canvasPage, canvasPanel, canvasView, homePage } from "./navigation";
import { resolveCanvasCommand } from "./resource";
import { testContext, testManifest } from "./test-build";

const leaves = (nodes: TreeNode[]): TreeNode[] =>
  nodes.flatMap((node) => (node.children ? leaves(node.children) : [node]));

test("design links open a standalone page and retain resource-specific panel placement", () => {
  expect(canvasPage.main).toMatchObject({
    kind: "view",
    view: canvasView.ref,
    presentation: "page",
    reuseViewForResources: true,
    cardinality: "one",
  });
  expect(canvasPage).toMatchObject({ panelView: canvasPanel.ref });
  expect(canvasPanel.item).toMatchObject({ kind: "binding", binding: { cardinality: "many" } });
});

test("the UI Canvas page lists each grouped canvas and links to it", async () => {
  const { ctx } = await testContext();
  if (homePage.main.kind !== "view") throw new Error("UI Canvas must open its list");
  const listId = homePage.main.view.id;
  const view = extension.views.find((view) => view.ref.id === listId)!;
  if (view.body.kind !== "tree") throw new Error("UI Canvas must list its canvases as a tree");
  const sections = await view.body.body(ctx);
  // The page must show canvases at once, not only closed folders.
  expect(sections).toMatchObject([
    { label: "Components", defaultExpanded: true },
    { label: "Design System", defaultExpanded: true },
  ]);
  const resources = sections.flatMap((section) => leaves(section.nodes));
  expect(resources.map((node) => node.resource!.id).sort()).toEqual(
    testManifest()
      .canvases.map((canvas) => canvas.id)
      .sort(),
  );
  for (const node of resources)
    expect(node.target).toMatchObject({
      kind: "page",
      resource: {
        type: "canvas",
        id: node.resource!.id,
        icon: "gallery-thumbnails",
        projectId: ctx.projectId,
        extensionId: "pstdio.canvas",
      },
    });
});

test("resolving a restored canvas replaces its stale resource icon", async () => {
  const { ctx } = await testContext();
  ctx.resource = { type: "canvas", id: "src/foundations.canvas.tsx", icon: "diamond" };
  expect(await resolveCanvasCommand.run(ctx, {})).toMatchObject({
    id: "src/foundations.canvas.tsx",
    icon: "gallery-thumbnails",
  });
});
