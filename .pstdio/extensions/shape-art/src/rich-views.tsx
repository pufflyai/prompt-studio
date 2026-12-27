import type { ViewContribution, ViewRef } from "@pstdio/sdk/extensions";
import { Panel, renderView } from "@pstdio/sdk/extensions/components";

export const renderStudio = <V extends ViewContribution>(source: V, view: ViewRef) =>
  renderView(source, (body) => (
    <>
      <Panel id="settings" view={view} side="right" />
      {body}
    </>
  ));
