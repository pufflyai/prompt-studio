import type { ViewContribution, ViewRef } from "@pstdio/sdk/extensions";
import { Panel, renderView } from "@pstdio/sdk/extensions/components";

export const renderSkill = <V extends ViewContribution>(source: V, view: ViewRef) =>
  renderView(source, (body) => (
    <>
      <Panel id="skill-details" view={view} side="right" />
      {body}
    </>
  ));
