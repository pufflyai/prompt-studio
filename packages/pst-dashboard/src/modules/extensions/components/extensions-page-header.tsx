import { selectExtensionUpgradeCandidates } from "pstdio-api-contracts/extension-host";
import { dashboardSelectedProjectIdContextKey } from "@/shared/app/project-context";
import { usePendingExtensionSourceChanges } from "@/shared/extensions/use-extension-mutation";
import { useProjectExtensions } from "@/shared/extensions/use-project-extensions";
import type { WorkbenchPanelRenderInput } from "@/workbench/public/index";
import { useWorkbenchStore } from "@/workbench/public/react";
import { canStartExtensionUpgrade } from "./extension-actions";
import { isIndividualExtension } from "./extension-filters";
import { ExtensionUpgradeProgress } from "./extension-upgrade-progress";
import { ExtensionsPanelHeader } from "./extensions-panel-header";
import { useExtensionPanelActions } from "./use-extension-panel-actions";

export const ExtensionsPageHeader = ({ input }: { input: WorkbenchPanelRenderInput }) => {
  const projectId = useWorkbenchStore(input.workbench.context.store, (state) => {
    const value = state.values[dashboardSelectedProjectIdContextKey];
    return typeof value === "string" ? value : undefined;
  });
  const inventory = useProjectExtensions(projectId);
  const changing = usePendingExtensionSourceChanges(projectId);
  const actions = useExtensionPanelActions(projectId, inventory.data?.upgradeConcurrency);
  const upgradable = selectExtensionUpgradeCandidates(
    inventory.data?.extensions.filter(isIndividualExtension) ?? [],
  ).filter(({ id }) => !changing(id) && canStartExtensionUpgrade(actions.actions[id]));
  return (
    <ExtensionsPanelHeader
      searchId={`extension-search-${input.instance.instanceId}`}
      filters={actions.filters}
      onFiltersChange={actions.setFilters}
      upgrade={
        (upgradable.length > 0 || actions.batch) && (
          <ExtensionUpgradeProgress
            compact
            batch={actions.batch}
            onUpgrade={() => void actions.handleUpgradeAll(upgradable)}
            onDismiss={actions.dismissBatch}
            upgradeCount={upgradable.length}
          />
        )
      }
    />
  );
};
