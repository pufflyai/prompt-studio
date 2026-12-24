import type { ViewContribution, ViewRef } from "@pstdio/sdk/extensions";
import { Panel, renderView } from "@pstdio/sdk/extensions/components";

export const renderThread = <V extends ViewContribution>(source: V, view: ViewRef) =>
  renderView(source, (body) => (
    <>
      <Panel id="thread-summary" view={view} side="right" />
      {body}
    </>
  ));
export const renderSettings = <V extends ViewContribution>(source: V, view: ViewRef) =>
  renderView(source, (body) => (
    <>
      <Panel id="settings-sections" view={view} side="left" />
      {body}
    </>
  ));
