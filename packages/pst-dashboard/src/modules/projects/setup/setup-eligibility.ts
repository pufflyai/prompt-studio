import { dashboardCommandIds } from "@/shared/app/commands";
import type { DashboardExtensionMetadata } from "@/shared/extensions/workbench-extension-contributions";
import type { WorkbenchModuleContext } from "@/workbench/public/index";
export type Reason = "created" | "return" | "manual";
const unavailable = (context: WorkbenchModuleContext) =>
  context.notifications.show({
    id: "dashboard.project-opening.unavailable",
    level: "warning",
    title: "Project setup couldn’t load",
    message: "Check the extension errors, then choose Open project setup.",
    actions: [{ commandId: dashboardCommandIds.openExtensions, title: "Open Extensions" }],
  });
const shouldOffer = async (
  ctx: WorkbenchModuleContext,
  command: DashboardExtensionMetadata["commands"][number],
  reason: Reason,
  opening: boolean,
) => {
  if (!validStatus(command)) return undefined;
  const status = await ctx.commands.executeCommand(command.id);
  if (status === "completed" || status === "skipped") return false;
  if (status === "new") return reason === "created" || opening;
  if (status === "started") return true;
  throw new Error("Invalid setup status");
};

const validStatus = (command: DashboardExtensionMetadata["commands"][number]) =>
  command.readOnly &&
  !command.mutating &&
  !command.requiresOwnerConfirmation &&
  !command.confirmation &&
  !command.resourceMutation &&
  !command.copyResultToClipboard &&
  !Object.keys(command.params ?? {}).length;

const hasSetupFailure = (metadata: DashboardExtensionMetadata) =>
  metadata.diagnostics.some(
    (entry) =>
      entry.severity === "error" &&
      (entry.code === "invalid_project_setup" || entry.extensionId === "pstdio.onboarding") &&
      !metadata.projectSetups?.some((setup) => setup.extensionId === entry.extensionId),
  );

export const reportSetupFailure = (context: WorkbenchModuleContext, metadata: DashboardExtensionMetadata) => {
  const failed = hasSetupFailure(metadata);
  if (failed) unavailable(context);
  else context.notifications.dismiss("dashboard.project-opening.unavailable");
  return failed;
};

export const resolveSetupViews = async (
  context: WorkbenchModuleContext,
  metadata: DashboardExtensionMetadata,
  reason: Reason,
  current: () => boolean,
  opening: boolean,
) => {
  const setups = metadata.projectSetups ?? [];
  let failed = reportSetupFailure(context, metadata);
  const views: string[] = [];
  for (const { view, extensionId } of setups) {
    const command = metadata.commands.find(
      (item) => item.extensionId === extensionId && item.id === `${extensionId}.command.project-setup-status`,
    );
    if (!command && reason === "return") continue;
    if (command && reason !== "manual") {
      const offer = await shouldOffer(context, command, reason, opening).catch(() => undefined);
      if (!current()) return { views: [], failed };
      if (offer === undefined) {
        failed = true;
        unavailable(context);
      }
      if (!offer) continue;
    }
    views.push(`${view.extensionId}.view.${view.id}`);
  }
  return { views, failed };
};
