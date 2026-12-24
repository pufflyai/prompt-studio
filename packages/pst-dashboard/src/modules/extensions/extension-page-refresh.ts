import type { PageLocation } from "@pstdio/sdk/extensions";
import type { WorkbenchModuleContext } from "@/workbench/public/index";

const barePage = (location: PageLocation | undefined) =>
  location && !location.resource && !location.parent && !location.params && !location.section && !location.position
    ? location.page
    : undefined;

export const createExtensionPageRefresh = (ctx: WorkbenchModuleContext) => {
  let displaced: PageLocation | undefined;
  let retired: PageLocation["page"] | undefined;

  return {
    clear() {
      displaced = undefined;
      retired = undefined;
    },
    retire() {
      // The first account lookup can retire the local catalog after URL boot.
      // Drop previously authorized resources and remember only the name of a bare page.
      displaced = undefined;
      const location = ctx.pages.store.getState().location;
      if (location) retired = barePage(location);
    },
    begin(projectId: string) {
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
        if (!page || ctx.pages.store.getState().location || !ctx.pageLocations.hasCurrentPageUrl(projectId)) return;
        const route = barePage(ctx.pageLocations.getBootLocation(projectId));
        if (route?.id === page.id && route.extensionId === page.extensionId) ctx.pageLocations.replay({ page: route });
      };
    },
  };
};
