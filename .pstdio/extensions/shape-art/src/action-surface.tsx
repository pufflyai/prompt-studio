import type { ViewRef } from "@pstdio/sdk/extensions";
import { composeSurface, ViewPanel } from "@pstdio/sdk/extensions/components";

export const createSurface = (owner: ViewRef, view: ViewRef) =>
  composeSurface(<ViewPanel id="settings" owner={owner} view={view} side="right" />);
