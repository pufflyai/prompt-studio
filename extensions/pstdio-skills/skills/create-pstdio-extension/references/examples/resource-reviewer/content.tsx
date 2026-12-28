import { defineResourceKind, defineView, l10n, type NavigationTarget, packageAsset } from "@pstdio/sdk/extensions";
import { Include, Panel, Tree } from "@pstdio/sdk/extensions/components";
import { catalog, getItem } from "./catalog";
import { inspector } from "./inspector";

export const itemKind = defineResourceKind({
  id: "review-item",
  label: l10n("item.label", "Review item"),
  icon: "file",
});

export const openItem = (id: string, projectId?: string) =>
  ({
    kind: "page",
    page: { kind: "page", id: "review" },
    resource: { type: itemKind.id, id, label: getItem(id).label, projectId },
  }) satisfies NavigationTarget;

export const items = defineView({
  id: "items",
  title: l10n("items.title", "Review items"),
  icon: "list",
  body: {
    kind: "composed",
    render: () => (
      <Tree
        body={(_ctx, { renderer }) => [
          {
            id: "items",
            collapsible: false,
            nodes: catalog.map(({ id, label }) => {
              const target = openItem(id, renderer.projectId);
              return {
                id,
                label,
                icon: "file",
                resource: target.resource,
                target,
                selected: renderer.resource?.id === id,
              };
            }),
          },
        ]}
      />
    ),
  },
});

export const preview = defineView({
  id: "preview",
  title: l10n("preview.title", "Preview"),
  body: {
    kind: "webview",
    entry: packageAsset("./preview-entry.tsx", import.meta.url),
    capabilities: ["commands.execute"],
  },
});

export const reviewer = defineView({
  id: "reviewer",
  title: l10n("review.title", "Resource reviewer"),
  body: {
    kind: "composed",
    render: () => (
      <>
        <Panel id="items" side="left">
          <Include view={items} />
        </Panel>
        <Include view={preview} />
        <Panel id="properties" title={l10n("inspector.title", "Properties")} icon="sliders-horizontal" side="right">
          {inspector()}
        </Panel>
      </>
    ),
  },
});
