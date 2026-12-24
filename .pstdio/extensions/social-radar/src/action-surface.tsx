import type { ViewRef } from "@pstdio/sdk/extensions";
import { composeSurface, ViewPanel } from "@pstdio/sdk/extensions/components";

export const createSurface = (owner: ViewRef, view: ViewRef, settings: ViewRef, sections: ViewRef) =>
  composeSurface(
    <>
      <ViewPanel id="thread-summary" owner={owner} view={view} side="right" />
      <ViewPanel id="settings-sections" owner={settings} view={sections} side="left" />
    </>,
  );
