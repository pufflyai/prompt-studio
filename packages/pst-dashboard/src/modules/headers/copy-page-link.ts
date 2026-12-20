import { workbenchText } from "@/i18n/workbench-text";
import { type WorkbenchModuleContext, workbenchBreadcrumbLocationMenuPath } from "@/workbench/public/index";

const copyPageLinkCommandId = "dashboard.page.copyLink";
const linkCopiedContextKey = "dashboard.page.linkCopied";
const linkCopiedFeedbackMs = 2000;

// The workbench writes every page location, including the selected document, into the browser URL.
// That URL is the canonical link to where the user is, so the breadcrumb can share it on every page.
// The menu stays open and the item itself confirms the copy, so no notification is needed. Both labels
// share one item id, so the highlighted row keeps its place while its label changes.
export const registerCopyPageLink = (ctx: WorkbenchModuleContext) => {
  let resetFeedback: ReturnType<typeof setTimeout> | undefined;
  ctx.commands.registerCommand(
    {
      id: copyPageLinkCommandId,
      get label() {
        return workbenchText("copyLink");
      },
      icon: "link",
    },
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
    id: copyPageLinkCommandId,
    commandId: copyPageLinkCommandId,
    closeOnSelect: false,
    when: `!${linkCopiedContextKey}`,
  });
  ctx.layout.registerMenuItem(workbenchBreadcrumbLocationMenuPath, {
    id: copyPageLinkCommandId,
    commandId: copyPageLinkCommandId,
    label: workbenchText("linkCopied"),
    icon: "check",
    closeOnSelect: false,
    when: linkCopiedContextKey,
  });
};
