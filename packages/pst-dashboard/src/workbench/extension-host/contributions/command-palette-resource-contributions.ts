import type { WorkbenchExtensionCommandPaletteResourceRecord } from "@pstdio/sdk/api";
import type { NavigationTarget, ResourceRef } from "@pstdio/sdk/extensions";
import { isNavigationHref } from "pst-api-contracts/extension-kernel";
import { text } from "pst-extensions/workbench";
import type { CommandPaletteResourceResult, Disposable } from "../../model";
import { toWorkbenchNavigationTarget } from "../host/extension-navigation-target";
import type { WorkbenchExtensionCommandContext } from "../host/workbench-extension-command";
import { executeWorkbenchExtensionCommand } from "../host/workbench-extension-command";

interface ResourceItem {
  id: string;
  label: string;
  description?: string;
  icon?: string;
  indicator?: { icon: string; color?: string; label?: string };
  keywords?: string[];
  target: NavigationTarget;
}
interface ProviderQueryResult {
  items?: ResourceItem[];
  nextCursor?: string;
}
const isProviderQueryResult = (value: unknown): value is ProviderQueryResult =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const commandIdOf = (
  command: Extract<
    NavigationTarget,
    {
      kind: "command";
    }
  >["target"]["command"],
  extensionId: string,
) => `${command.extensionId ?? extensionId}.command.${command.id}`;
const activateTarget = async (
  context: WorkbenchExtensionCommandContext,
  record: WorkbenchExtensionCommandPaletteResourceRecord,
  item: ResourceItem,
) => {
  const { target } = item;
  if (target.kind === "command") {
    await executeWorkbenchExtensionCommand(context, commandIdOf(target.target.command, record.extensionId), {
      params: target.target.params,
      foreground: true,
    });
    // A selected command may mutate extension data; refresh providers so a reopened
    // palette reflects the change without an app reload.
    context.workbench.commandPaletteResources.refresh();
    return;
  }
  await context.workbench.navigation.openTarget(
    toWorkbenchNavigationTarget(target, {
      extensionId: record.extensionId,
    }),
  );
};
const targetResource = (target: NavigationTarget): ResourceRef | undefined => {
  if (target.kind === "page" || target.kind === "panel") return target.resource;
  if (target.kind === "compound") return target.targets.find((step) => step.resource)?.resource;
  return undefined;
};
const linkedResource = (
  context: WorkbenchExtensionCommandContext,
  record: WorkbenchExtensionCommandPaletteResourceRecord,
  item: ResourceItem,
  href: Extract<NavigationTarget, { kind: "href" }> | undefined,
): ResourceRef | undefined => {
  const resource = targetResource(item.target);
  // A URL can be both the resource ID and its external destination. An item can also open a page
  // about another kind of resource, for example a preview that opens its Cloud workspace.
  const identifiesKind = href ? item.id === href.href : resource && resource.type !== record.resourceKind;
  if (record.resourceKind && identifiesKind) {
    return {
      type: record.resourceKind,
      id: item.id,
      extensionId: record.resourceKindExtensionId ?? record.extensionId,
      projectId: context.projectId,
      label: item.label,
      icon: item.icon,
    };
  }
  return (
    resource && {
      ...resource,
      projectId: resource.projectId ?? context.projectId,
      extensionId: resource.extensionId ?? record.extensionId,
    }
  );
};
const toResult = (
  context: WorkbenchExtensionCommandContext,
  record: WorkbenchExtensionCommandPaletteResourceRecord,
  groupLabel: string,
  item: ResourceItem,
): CommandPaletteResourceResult => {
  const target =
    item.target.kind === "href" && isNavigationHref(item.target.href, globalThis.location?.origin)
      ? item.target
      : undefined;
  return {
    id: `${record.id}:${item.id}`,
    target,
    resource: linkedResource(context, record, item, target),
    label: item.label,
    description: item.description,
    icon: item.icon,
    indicator: item.indicator,
    keywords: item.keywords,
    group: groupLabel,
    activate: () => activateTarget(context, record, item),
  };
};
export const registerWorkbenchExtensionCommandPaletteResources = (
  context: WorkbenchExtensionCommandContext,
  records: readonly WorkbenchExtensionCommandPaletteResourceRecord[],
) => {
  const disposables: Disposable[] = [];
  for (const record of records) {
    const groupLabel = text(record.title, record.id);
    disposables.push(
      context.workbench.commandPaletteResources.registerProvider({
        id: record.id,
        extensionId: record.extensionId,
        title: groupLabel,
        resourceKind: record.resourceKind,
        refreshEventIds: record.refreshEventIds,
        query: async ({ query, limit, signal, page }) => {
          const cursor = page?.cursors?.get(record.id);
          const activeResource = context.workbench.getActiveResource();
          const value = await executeWorkbenchExtensionCommand(context, record.queryHandlerId, {
            signal,
            params: {
              projectId: context.projectId,
              modeId: context.workbench.modes.getActiveModeId(),
              activeResource: activeResource,
              providerId: record.id,
              query,
              limit,
              ...(cursor ? { cursor } : {}),
            },
          });
          if (!isProviderQueryResult(value)) return [];
          if (typeof value.nextCursor === "string" && value.nextCursor && value.nextCursor !== cursor)
            page?.next.set(record.id, value.nextCursor);
          return (value.items ?? []).map((item) => toResult(context, record, groupLabel, item));
        },
      }),
    );
  }
  return {
    dispose() {
      for (let index = disposables.length - 1; index >= 0; index -= 1) disposables[index]?.dispose();
    },
  };
};
