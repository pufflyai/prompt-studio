import type {
  ExtensionDiagnostic,
  ExtensionSettingValueRecord,
  ProjectExtensionInstance,
  WorkbenchExtensionAutomationRecord,
} from "@pstdio/sdk/api";
import { AlertMessage, Switch } from "@pstdio/ui";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { Blocks, SlidersHorizontal, Timer } from "lucide-react";
import type { AgentInfo } from "pstdio-api-contracts";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { PageContentLayout } from "@/shared/components/page-content-layout";
import { createExtensionStringResolver } from "@/shared/extensions/extension-localization";
import type { DashboardExtensionMetadata } from "@/shared/extensions/types";
import type { WorkbenchCore } from "../../../workbench/model";
import type { ExecuteOptionCommand } from "../../../workbench/shell/command-palette/command-option-resolver";
import { ExtensionActionFeedback, type ExtensionActionState } from "./extension-action-feedback";
import { ExtensionContributions } from "./extension-contributions";
import { ExtensionDeleteSection } from "./extension-delete-section";
import { ExtensionDetailControls } from "./extension-detail-controls";
import { ExtensionDetailHealth } from "./extension-detail-health";
import { ExtensionHealthPopover } from "./extension-health-popover";
import { ExtensionHostAccess, hasExtensionHostAccess } from "./extension-host-access";
import { ExtensionIcon } from "./extension-icon";
import { ExtensionAuthorBadge, ExtensionScopeBadge } from "./extension-labels";
import { ExtensionManagementNotice } from "./extension-management-notice";
import { ExtensionSettingsForm } from "./extension-settings-form";
import { settingsToParams } from "./extension-settings-params";

export interface ExtensionDetailProps {
  projectId?: string;
  workbench?: WorkbenchCore;
  extension: ProjectExtensionInstance;
  metadata: DashboardExtensionMetadata | undefined;
  hasStaleEnvironmentGrant?: boolean;
  automations: WorkbenchExtensionAutomationRecord[];
  diagnostics: ExtensionDiagnostic[];
  unavailableHarnesses?: AgentInfo[];
  settings: ExtensionSettingValueRecord[];
  settingsViews?: ReactNode;
  actionFeedback?: ReactNode;
  upgradeAction?: ExtensionActionState;
  onDismissUpgrade?: (action: ExtensionActionState) => void;
  onRetryUpgrade?: () => void;
  toggleAction?: ExtensionActionState;
  onDismissToggle?: () => void;
  onRetryToggle?: () => void;
  reloading?: boolean;
  sourceChanging?: boolean;
  upgrading?: boolean;
  uninstalling?: boolean;
  togglingAutomation?: boolean;
  onToggle: (enabled: boolean) => void;
  onToggleAutomation: (automation: WorkbenchExtensionAutomationRecord, enabled: boolean) => void;
  /** Runs the commands that load a setting's choices. */
  executeOptionCommand: ExecuteOptionCommand;
  /** `undefined` removes the saved value. */
  onChangeSetting: (key: string, value: unknown) => void;
  onReload: () => void;
  onUpgrade: () => void;
  onUninstall: () => void;
}

const ExtensionAvatar = ({ icon }: { icon?: string }) => (
  <div
    className="dashboard-row"
    style={{
      justifyContent: "center",
      width: "calc(var(--ui-spacing) * 11)",
      height: "calc(var(--ui-spacing) * 11)",
      flexShrink: "0",
      borderWidth: "1px",
      borderStyle: "solid",
      borderColor: "var(--pstdio-border-subtle)",
      borderRadius: "var(--ui-radius)",
      backgroundColor: "var(--pstdio-surface-subtle)",
    }}
  >
    <ExtensionIcon name={icon} size="md" />
  </div>
);

const ExtensionIdentity = ({ extension }: Pick<ExtensionDetailProps, "extension">) => (
  <div className="dashboard-stack" style={{ gap: 0, flex: "1", minWidth: 0 }}>
    <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
      {extension.displayName}
    </p>
    <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", flexWrap: "wrap" }}>
      <ExtensionAuthorBadge author={extension.author} />
      <ExtensionScopeBadge scope={extension.scope} />
    </div>
    <p className="dashboard-mono-caption" style={{ color: "var(--pstdio-fg-disabled)" }}>
      {extension.extensionId}
      {extension.version ? ` · v${extension.version}` : ""}
    </p>
  </div>
);

const extensionHostAccess = ({ projectId, extension, metadata, hasStaleEnvironmentGrant }: ExtensionDetailProps) => ({
  projectId,
  extensionId: extension.extensionId,
  connections: metadata?.connections ?? [],
  showEnvironment: Boolean(extension.processEnvironment?.length || hasStaleEnvironmentGrant),
});

export const ExtensionDetail = (props: ExtensionDetailProps) => {
  const {
    extension,
    projectId,
    metadata,
    automations,
    diagnostics,
    unavailableHarnesses = [],
    settings,
    settingsViews,
    actionFeedback,
    upgradeAction,
    onDismissUpgrade,
    onRetryUpgrade,
    toggleAction,
    onDismissToggle,
    onRetryToggle,
    reloading,
    sourceChanging,
    upgrading,
    uninstalling,
    togglingAutomation,
    onToggle,
    onToggleAutomation,
    executeOptionCommand,
    onChangeSetting,
    onReload,
    onUpgrade,
    onUninstall,
  } = props;
  const { t } = useTranslation("projects");
  const toggling = toggleAction?.status === "running";
  const changingSource = [toggling, reloading, uninstalling, upgrading, sourceChanging].some(Boolean);
  const resolveString = createExtensionStringResolver(getRuntimeCollections(), projectId);
  const failed = extension.status === "error";
  // Changed source on disk is adopted by reloading it. Upgrade is only for sources a release replaces.
  const showReload = !extension.canUpgrade && extension.updateAvailable;
  const hasErrorDiagnostics = diagnostics.some((diagnostic) => diagnostic.severity === "error");
  const hasSettings = settingsToParams(settings, {}, resolveString).length > 0;
  const hostAccess = extensionHostAccess(props);
  const hasHostAccess = hasExtensionHostAccess(hostAccess);
  const hasSettingsContent = hasSettings || Boolean(settingsViews) || hasHostAccess || automations.length > 0;
  const [tab, setTab] = useState("settings");

  return (
    <Tabs
      value={hasSettingsContent ? tab : "contributions"}
      onValueChange={(value) => value !== null && setTab(value)}
      style={{ height: "100%", minHeight: 0 }}
    >
      <PageContentLayout
        testId="extension-detail"
        header={
          <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
            <div
              className="dashboard-stack"
              style={{
                gap: "var(--pstdio-space-xl)",
                paddingInline: "var(--pstdio-space-2xl)",
                paddingTop: "var(--pstdio-space-2xl)",
              }}
            >
              <div className="dashboard-row" style={{ gap: "var(--pstdio-space-xl)", flexWrap: "wrap" }}>
                <ExtensionAvatar icon={extension.icon} />
                <ExtensionIdentity extension={extension} />
                {unavailableHarnesses.length > 0 && (
                  <ExtensionHealthPopover
                    extension={extension}
                    diagnostics={diagnostics}
                    unavailableHarnesses={unavailableHarnesses}
                    upgrading={changingSource}
                    onUpgrade={onUpgrade}
                  />
                )}
                <ExtensionDetailControls
                  extension={extension}
                  upgradeAction={upgradeAction}
                  onUpgrade={onUpgrade}
                  onDismissUpgrade={onDismissUpgrade}
                  onRetryUpgrade={onRetryUpgrade}
                  reloading={reloading}
                  onReload={onReload}
                  toggleAction={toggleAction}
                  onToggle={onToggle}
                  changing={changingSource}
                  showReload={showReload}
                />
              </div>

              <ExtensionActionFeedback
                action={toggleAction}
                onDismiss={onDismissToggle}
                onRetry={onRetryToggle}
                retryDisabled={changingSource || Boolean(extension.choiceRestriction)}
              />
              {actionFeedback}
              <ExtensionManagementNotice extension={extension} />
              {extension.description && (
                <p className="dashboard-text-small" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
                  {extension.description}
                </p>
              )}

              {showReload && (
                <p
                  data-testid="extension-reload-hint"
                  className="dashboard-label-caption"
                  style={{ color: "var(--ui-muted-foreground)" }}
                >
                  {t("projectSettings.extensionsPanel.reload.hint")}
                </p>
              )}

              <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-2xs)" }}>
                <p className="dashboard-label-caption" style={{ color: "var(--pstdio-fg-disabled)" }}>
                  {t("projectSettings.extensionsPanel.detail.sourcePath")}
                </p>
                <p
                  data-testid="extension-detail-source-path"
                  className="dashboard-mono-caption"
                  style={{ color: "var(--ui-muted-foreground)", wordBreak: "break-all" }}
                >
                  {extension.sourcePath}
                </p>
              </div>

              {failed && (
                <ExtensionDetailHealth extension={extension} upgrading={changingSource} onUpgrade={onUpgrade} />
              )}

              {!failed && diagnostics.length > 0 && (
                <AlertMessage
                  status={hasErrorDiagnostics ? "error" : "warning"}
                  title={t("projectSettings.extensionsPanel.health.issues", { count: diagnostics.length })}
                  data-testid="extension-detail-issues"
                >
                  {diagnostics.slice(0, 4).map((diagnostic, index) => (
                    <p key={`${diagnostic.code}-${index}`} className="dashboard-label-caption">
                      {diagnostic.code}: {diagnostic.message}
                    </p>
                  ))}
                </AlertMessage>
              )}
            </div>
            <TabsList>
              {hasSettingsContent && (
                <TabsTab value="settings">
                  <SlidersHorizontal size={14} />
                  {t("projectSettings.extensionsPanel.detail.tabs.settings")}
                </TabsTab>
              )}
              <TabsTab value="contributions" onClick={() => setTab("contributions")}>
                <Blocks size={14} />
                {t("projectSettings.extensionsPanel.detail.tabs.contributions")}
              </TabsTab>
            </TabsList>
          </div>
        }
      >
        <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-2xl)" }}>
          {hasSettingsContent && (
            <TabsPanel value="settings" keepMounted>
              <div
                className="dashboard-stack"
                style={{ gap: "var(--pstdio-space-2xl)", paddingInline: "var(--pstdio-space-2xl)" }}
              >
                {hasSettings ? (
                  <ExtensionSettingsForm
                    resolveString={resolveString}
                    settings={settings}
                    executeOptionCommand={executeOptionCommand}
                    onChangeSetting={onChangeSetting}
                  />
                ) : null}
                {settingsViews}

                {hasHostAccess ? <ExtensionHostAccess {...hostAccess} /> : null}

                {automations.length > 0 && (
                  <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
                    <div className="dashboard-row" style={{ gap: "var(--pstdio-space-xs)" }}>
                      <Timer
                        aria-hidden="true"
                        style={{ width: 12, height: 12, flexShrink: 0, color: "var(--pstdio-fg-disabled)" }}
                      />
                      <p
                        className="dashboard-label-caption"
                        style={{
                          fontWeight: 500,
                          color: "var(--pstdio-fg-disabled)",
                          textTransform: "uppercase",
                          letterSpacing: "0.06em",
                        }}
                      >
                        {t("projectSettings.extensionsPanel.automations.title")}
                      </p>
                    </div>
                    {automations.map((automation) => (
                      <div
                        key={automation.id}
                        data-testid="extension-automation-row"
                        className="dashboard-row"
                        style={{ gap: "var(--pstdio-space-xl)", minHeight: "calc(var(--ui-spacing) * 7)" }}
                      >
                        <div className="dashboard-stack" style={{ gap: 0, flex: "1", minWidth: 0 }}>
                          <p
                            className="dashboard-label-small"
                            style={{
                              fontWeight: 400,
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {resolveString(automation.title, automation.extensionId)}
                          </p>
                          <p
                            className="dashboard-mono-caption"
                            style={{
                              color: "var(--pstdio-fg-disabled)",
                              overflow: "hidden",
                              textOverflow: "ellipsis",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {automation.commandId} ·{" "}
                            {t("projectSettings.extensionsPanel.automations.cron", { cron: automation.cron })}
                          </p>
                        </div>
                        <Switch
                          size="sm"
                          checked={automation.enabled}
                          disabled={togglingAutomation || changingSource}
                          onCheckedChange={(details) => onToggleAutomation(automation, details.checked)}
                          aria-label={t("projectSettings.extensionsPanel.automations.toggleAriaLabel", {
                            name: resolveString(automation.title, automation.extensionId),
                          })}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </TabsPanel>
          )}

          <TabsPanel value="contributions" keepMounted>
            <div
              className="dashboard-stack"
              style={{ gap: "var(--ui-spacing)", paddingInline: "var(--pstdio-space-2xl)" }}
            >
              <ExtensionContributions
                resolveString={resolveString}
                workbench={props.workbench}
                metadata={metadata}
                extensionId={extension.extensionId}
                automations={automations}
              />
            </div>
          </TabsPanel>
          <ExtensionDeleteSection
            scope={extension.scope}
            uninstalling={uninstalling}
            disabled={changingSource || Boolean(extension.sourceRestriction)}
            onUninstall={onUninstall}
          />
        </div>
      </PageContentLayout>
    </Tabs>
  );
};
