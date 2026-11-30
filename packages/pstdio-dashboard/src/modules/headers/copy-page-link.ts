import { type WorkbenchModuleContext, workbenchBreadcrumbLocationMenuPath } from "@pstdio/workbench";

const copyPageLinkCommandId = "dashboard.page.copyLink";
const linkCopiedContextKey = "dashboard.page.linkCopied";
const linkCopiedFeedbackMs = 2000;

// The workbench writes every page location, including the selected document, into the browser URL.
// That URL is the canonical link to where the user is, so the breadcrumb can share it on every page.
// The menu stays open and the item itself confirms the copy, so no notification is needed.
export const registerCopyPageLink = (ctx: WorkbenchModuleContext) => {
  let resetFeedback: ReturnType<typeof setTimeout> | undefined;
  ctx.commands.registerCommand(
    { id: copyPageLinkCommandId, label: "Copy link", icon: "link" },
    {
      execute: async () => {
        await navigator.clipboard.writeText(window.location.href);
        clearTimeout(resetFeedback);
        ctx.context.set(linkCopiedContextKey, true);
        resetFeedback = setTimeout(() => ctx.context.set(linkCopiedContextKey, false), linkCopiedFeedbackMs);
      },
    },
  );
  ctx.layout.registerMenuItem(workbenchBreadcrumbLocationMenuPath, {
    commandId: copyPageLinkCommandId,
    closeOnSelect: false,
    when: `!${linkCopiedContextKey}`,
  });
  ctx.layout.registerMenuItem(workbenchBreadcrumbLocationMenuPath, {
    commandId: copyPageLinkCommandId,
    label: "Link copied",
    icon: "check",
    closeOnSelect: false,
    when: linkCopiedContextKey,
  });
};
