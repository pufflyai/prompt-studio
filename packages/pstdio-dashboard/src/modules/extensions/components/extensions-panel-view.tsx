import type {
  ExtensionDiagnostic,
  MarketplaceExtension,
  ProjectExtensionInstance,
  WorkbenchExtensionAutomationRecord,
  WorkbenchExtensionHarnessRecord,
} from "@pstdio/sdk/api";
import { Badge } from "@pstdio/ui-core/components";
import { Button as SdkButton } from "@ui-sdk/react/button";
import type { AgentInfo } from "pstdio-api-contracts";
import { selectExtensionUpgradeCandidates } from "pstdio-api-contracts/extension-host";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { PageContentLayout } from "@/shared/components/page-content-layout";
import { ExtensionActionFeedback, type ExtensionActionState } from "./extension-action-feedback";
import { canStartExtensionUpgrade, type ExtensionUpgradeBatch, marketplaceActionKey } from "./extension-actions";
import { defaultExtensionFilters, type ExtensionFilters, matchesExtensionSearch } from "./extension-filters";
import { ExtensionFolderDropZone } from "./extension-folder-drop-zone";
import { unavailableExtensionHarnesses } from "./extension-harness-availability";
import { ExtensionListRow } from "./extension-list-row";
import { ExtensionUpgradeProgress } from "./extension-upgrade-progress";
import { ExtensionsColumnHeader, ExtensionsPanelHeader } from "./extensions-panel-header";
import { MarketplaceExtensionRow } from "./marketplace-extension-row";

export interface ExtensionsPanelViewProps {
  projectId?: string;
  header?: ReactNode;
  filters?: ExtensionFilters;
  onFiltersChange?: (filters: ExtensionFilters) => void;
  rowRef?: (id: string, node: HTMLButtonElement | null) => void;
  searchRef?: (node: HTMLInputElement | null) => void;
  extensions: ProjectExtensionInstance[];
  sourceChangingIds?: ReadonlySet<string>;
  actionStates?: Record<string, ExtensionActionState>;
  onDismissAction?: (id: string, expected?: ExtensionActionState) => void;
  onDismissBatch?: (batch: ExtensionUpgradeBatch) => void;
  onRetryAction?: (id: string) => void;
  batch?: ExtensionUpgradeBatch;
  marketplace: MarketplaceExtension[];
  diagnostics: ExtensionDiagnostic[];
  automations: WorkbenchExtensionAutomationRecord[];
  harnesses?: WorkbenchExtensionHarnessRecord[];
  agents?: AgentInfo[];
  togglingAutomation?: boolean | ReadonlySet<string>;
  onToggle?: (extension: ProjectExtensionInstance, enabled: boolean) => void;
  onToggleAutomation?: (
    extension: ProjectExtensionInstance,
    automation: WorkbenchExtensionAutomationRecord,
    enabled: boolean,
  ) => Promise<unknown>;
  onUpgrade?: (extension: ProjectExtensionInstance) => void;
  onOpen?: (extension: ProjectExtensionInstance) => void;
  onInstallMarketplace?: (extension: MarketplaceExtension) => void;
  onOpenMarketplace?: (extension: MarketplaceExtension) => void;
  onUpgradeAll?: (extensions: ProjectExtensionInstance[]) => void;
  onDropFolder?: (directory: FileSystemDirectoryEntry) => void;
}

const compareDisplayName = (a: { displayName: string }, b: { displayName: string }) =>
  a.displayName.localeCompare(b.displayName);

const getDiagnosticsByExtensionId = (extensions: ProjectExtensionInstance[], diagnostics: ExtensionDiagnostic[]) => {
  const installedExtensionIds = new Set(extensions.map((extension) => extension.extensionId));
  const diagnosticsByExtensionId = new Map<string, ExtensionDiagnostic[]>();

  for (const diagnostic of diagnostics) {
    if (!diagnostic.extensionId || !installedExtensionIds.has(diagnostic.extensionId)) continue;

    const extensionDiagnostics = diagnosticsByExtensionId.get(diagnostic.extensionId) ?? [];
    extensionDiagnostics.push(diagnostic);
    diagnosticsByExtensionId.set(diagnostic.extensionId, extensionDiagnostics);
  }

  return diagnosticsByExtensionId;
};

export const ExtensionsPanelView = (props: ExtensionsPanelViewProps) => {
  const {
    extensions,
    actionStates = {},
    sourceChangingIds,
    onDismissAction,
    onRetryAction,
    onDismissBatch,
    batch,
    marketplace,
    diagnostics,
    automations,
    harnesses,
    agents,
    togglingAutomation,
    onToggle,
    onToggleAutomation,
    onUpgrade,
    onOpen,
    onInstallMarketplace,
    onOpenMarketplace,
    onUpgradeAll,
    onDropFolder,
  } = props;
  const { t } = useTranslation("projects");
  const [localFilters, setLocalFilters] = useState(defaultExtensionFilters);
  const filters = props.filters ?? localFilters;
  const onFiltersChange = props.onFiltersChange ?? setLocalFilters;
  const clearSearch = () => onFiltersChange(defaultExtensionFilters);
  const matches = (extension: ProjectExtensionInstance | MarketplaceExtension) =>
    matchesExtensionSearch(extension, filters.search);

  const diagnosticsByExtensionId = getDiagnosticsByExtensionId(extensions, diagnostics);
  const sortedExtensions = [...extensions].sort(compareDisplayName);
  const visible = sortedExtensions.filter(matches);
  const availableMarketplace = marketplace.filter((extension) => !extension.installed).sort(compareDisplayName);
  const visibleMarketplace = availableMarketplace.filter(matches);
  const groups = [
    { key: "enabled", extensions: visible.filter((extension) => extension.enabled) },
    { key: "installed", extensions: visible.filter((extension) => !extension.enabled) },
  ];
  const upgradable = selectExtensionUpgradeCandidates(extensions).filter(
    ({ id }) => !sourceChangingIds?.has(id) && canStartExtensionUpgrade(actionStates[id]),
  );
  const folderAction = actionStates.$folder;

  return (
    <div style={{ width: "100%", height: "100%", flex: "1", minHeight: 0, minWidth: 0, containerType: "inline-size" }}>
      <PageContentLayout
        testId="extensions-panel"
        header={
          <div className="dashboard-stack" style={{ gap: 0 }}>
            {props.header === undefined ? (
              <ExtensionsPanelHeader
                searchRef={props.searchRef}
                filters={filters}
                onFiltersChange={onFiltersChange}
                upgrade={
                  (upgradable.length > 0 || batch) && (
                    <ExtensionUpgradeProgress
                      batch={batch}
                      onUpgrade={() => onUpgradeAll?.(upgradable)}
                      onDismiss={onDismissBatch}
                      upgradeCount={upgradable.length}
                    />
                  )
                }
              />
            ) : (
              props.header
            )}
            <ExtensionsColumnHeader />
          </div>
        }
      >
        {visible.length === 0 && (
          <div
            data-testid="extensions-empty"
            className="dashboard-stack"
            style={{ gap: "var(--pstdio-space-xl)", padding: "var(--pstdio-space-2xl)", alignItems: "start" }}
          >
            <p className="dashboard-text-small" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
              {extensions.length === 0
                ? t("projectSettings.extensionsPanel.empty")
                : t("projectSettings.extensionsPanel.noMatches")}
            </p>
            {filters.search && (
              <SdkButton data-variant="outline" data-size="xs" onClick={clearSearch}>
                {t("projectSettings.extensionsPanel.clearSearch")}
              </SdkButton>
            )}
          </div>
        )}
        <div className="dashboard-stack" style={{ gap: 0 }}>
          {groups
            .filter((group) => group.extensions.length > 0)
            .flatMap((group) => [
              <div
                key={group.key}
                data-testid={`extensions-group-${group.key}`}
                className="dashboard-row"
                style={{
                  gap: "var(--pstdio-space-lg)",
                  paddingInline: "var(--pstdio-space-2xl)",
                  paddingBlock: "var(--pstdio-space-lg)",
                  backgroundColor: "var(--pstdio-surface-subtle)",
                  borderBottomWidth: "1px",
                  borderBottomStyle: "solid",
                  borderColor: "var(--pstdio-border-subtle)",
                }}
              >
                <h2 className="dashboard-label-caption" style={{ fontWeight: 500 }}>
                  {t(`projectSettings.extensionsPanel.${group.key}Group`)}
                </h2>
                <Badge shape="circle">{group.extensions.length}</Badge>
              </div>,
              ...group.extensions.map((extension) => (
                <ExtensionListRow
                  projectId={props.projectId}
                  key={extension.id}
                  rowRef={(node) => props.rowRef?.(`installed:${extension.id}`, node)}
                  extension={extension}
                  diagnostics={diagnosticsByExtensionId.get(extension.extensionId) ?? []}
                  automations={automations.filter((automation) => automation.extensionInstanceId === extension.id)}
                  unavailableHarnesses={unavailableExtensionHarnesses(extension, harnesses, agents)}
                  togglingAutomation={
                    typeof togglingAutomation === "boolean" ? togglingAutomation : togglingAutomation?.has(extension.id)
                  }
                  action={actionStates[extension.id]}
                  sourceChanging={sourceChangingIds?.has(extension.id)}
                  onDismissAction={(expected) => onDismissAction?.(extension.id, expected)}
                  onRetryAction={() => onRetryAction?.(extension.id)}
                  onToggle={(enabled) => onToggle?.(extension, enabled)}
                  onToggleAutomation={async (automation, enabled) =>
                    onToggleAutomation?.(extension, automation, enabled)
                  }
                  onUpgrade={() => onUpgrade?.(extension)}
                  onOpen={() => onOpen?.(extension)}
                />
              )),
            ])}
        </div>

        <p
          className="dashboard-label-caption"
          style={{
            paddingInline: "var(--pstdio-space-2xl)",
            paddingTop: "var(--pstdio-space-xl)",
            paddingBottom: "var(--pstdio-space-xs)",
            fontWeight: 500,
            color: "var(--pstdio-fg-disabled)",
          }}
        >
          {t("projectSettings.extensionsPanel.marketplace.group", { count: availableMarketplace.length })}
        </p>
        {availableMarketplace.length === 0 && (
          <p
            className="dashboard-text-small"
            style={{
              paddingInline: "var(--pstdio-space-2xl)",
              paddingBlock: "var(--pstdio-space-xl)",
              fontWeight: 400,
              color: "var(--ui-muted-foreground)",
            }}
          >
            {t("projectSettings.extensionsPanel.marketplace.allInstalled")}
          </p>
        )}
        {availableMarketplace.length > 0 && visibleMarketplace.length === 0 && (
          <p
            className="dashboard-text-small"
            style={{
              paddingInline: "var(--pstdio-space-2xl)",
              paddingBlock: "var(--pstdio-space-xl)",
              fontWeight: 400,
              color: "var(--ui-muted-foreground)",
            }}
          >
            {t("projectSettings.extensionsPanel.noMatches")}
          </p>
        )}
        {visibleMarketplace.map((extension) => (
          <MarketplaceExtensionRow
            key={extension.installName}
            rowRef={(node) => props.rowRef?.(`marketplace:${extension.installName}`, node)}
            extension={extension}
            action={actionStates[marketplaceActionKey(extension.installName)]}
            onDismissAction={(expected) => onDismissAction?.(marketplaceActionKey(extension.installName), expected)}
            onRetryAction={() => onRetryAction?.(marketplaceActionKey(extension.installName))}
            onInstall={() => onInstallMarketplace?.(extension)}
            onOpen={() => onOpenMarketplace?.(extension)}
          />
        ))}

        <div
          className="dashboard-stack"
          style={{ gap: "var(--ui-spacing)", padding: "var(--pstdio-space-2xl)", position: "relative" }}
        >
          <ExtensionActionFeedback
            action={folderAction}
            onDismiss={() => onDismissAction?.("$folder", folderAction)}
            onRetry={() => onRetryAction?.("$folder")}
          />
          <ExtensionFolderDropZone
            addingLabel={folderAction?.status === "running" ? folderAction.label : undefined}
            onDropFolder={(folder) => onDropFolder?.(folder)}
          />
        </div>
      </PageContentLayout>
    </div>
  );
};
