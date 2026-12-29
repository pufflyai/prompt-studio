import type { PageRef } from "@pstdio/sdk/extensions";
import type { WorkbenchCore } from "../../../model/index";
export const pigeonHomePage: PageRef = { extensionId: "preview.showcases", kind: "page", id: "pigeon" };
export const pigeonReader = { extensionId: "preview.showcases", kind: "placement", id: "pigeon.reader" } as const;
export const selectPigeonThread = (workbench: WorkbenchCore, id: string) => {
  workbench.pageLocations.updateParams({ selection: id });
  return workbench.navigation.openPanel({ panel: pigeonReader });
};
