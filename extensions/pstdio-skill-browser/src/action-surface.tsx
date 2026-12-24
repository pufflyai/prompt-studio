import type { ViewRef } from "@pstdio/sdk/extensions";
import { composeSurface, ViewPanel } from "@pstdio/sdk/extensions/components";

export const createSurface = (owner: ViewRef, view: ViewRef) =>
  composeSurface(<ViewPanel id="skill-details" owner={owner} view={view} side="right" />);
