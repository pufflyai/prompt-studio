import type { PageLocation } from "@pstdio/sdk/extensions";
import type { WorkbenchModuleContext } from "@/workbench/public/index";

export const createExtensionPageRefresh = (ctx: WorkbenchModuleContext, accountId: () => string | undefined) => {
  let discovering = accountId() === "local";
  let displaced: PageLocation | undefined;
  let retired: PageLocation["page"] | undefined;

  return {
    clear() {
      displaced = undefined;
      retired = undefined;
    },
    retire() {
      // The first account lookup can retire the local catalog after URL boot.
      // Keep only the page name while the new catalog loads.
      displaced = undefined;
      const location = ctx.pages.store.getState().location;
      retired = discovering ? location?.page : undefined;
    },
    begin(projectId: string) {
      const signedIn = accountId() !== "local";
      if (signedIn) discovering = false;
      const previous = displaced ?? ctx.pages.store.getState().location;
      return (replaced: boolean) => {
        const page = retired;
        retired = undefined;
        if (previous && (replaced || displaced)) {
          const replay = ctx.pageLocations.replay(previous);
          displaced = replay.ok ? undefined : previous;
          return;
        }
        // A fallback page or user navigation wins. Resolve the current URL using only
        // the replacement catalog. Never replay a saved location from another account.
        if (!signedIn || !page || ctx.pages.store.getState().location) return;
        const route = ctx.pageLocations.getBootLocation(projectId, "url-only");
        if (route?.page.id === page.id && route.page.extensionId === page.extensionId) ctx.pageLocations.replay(route);
      };
    },
  };
};
