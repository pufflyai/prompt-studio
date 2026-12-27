import type { ViewContribution, ViewRef } from "@pstdio/sdk/extensions";
import { Panel, renderView } from "@pstdio/sdk/extensions/components";
export const renderPreview = (preview: ViewContribution, tree: ViewRef, inspector: ViewRef) =>
  renderView(preview, (body) => (
    <>
      <Panel id="items" view={tree} side="left" />
      {body}
      <Panel id="properties" view={inspector} side="right" />
    </>
  ));
