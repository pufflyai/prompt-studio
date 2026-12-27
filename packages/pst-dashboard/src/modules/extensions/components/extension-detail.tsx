import { Button, Stack, Text } from "@chakra-ui/react";
import type { ExtensionDiagnostic, ProjectExtensionInstance } from "@pstdio/sdk/api";
import { AlertMessage } from "@pstdio/ui";
import { SlidersHorizontal } from "lucide-react";
import type { AgentInfo } from "pst-api-contracts";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { PageContentLayout } from "@/shared/components/page-content-layout";
import { createExtensionStringResolver } from "@/shared/extensions/extension-localization";
import type { DashboardExtensionMetadata } from "@/shared/extensions/types";
import type { WorkbenchCore } from "@/workbench/public/index";
import { ExtensionActionFeedback, type ExtensionActionState } from "./extension-action-feedback";
import { ExtensionContributions } from "./extension-contributions";
import { ExtensionDetailControls } from "./extension-detail-controls";
import { ExtensionDetailHeader } from "./extension-detail-header";
import { ExtensionDetailHealth } from "./extension-detail-health";
import { ExtensionHealthPopover } from "./extension-health-popover";
import { ExtensionManagementNotice } from "./extension-management-notice";
import { ProjectAccess, SourceDetails } from "./extension-source";
import { InstallationMenu } from "./installation-menu";

export interface ExtensionDetailProps {
  registry?: { url: string; extensionId: string };
  projectId?: string;
  workbench?: WorkbenchCore;
  extension: ProjectExtensionInstance;
  releasedAt?: string | null;
  metadata: DashboardExtensionMetadata | undefined;
  diagnostics: ExtensionDiagnostic[];
  unavailableHarnesses?: AgentInfo[];
  onConfigure?: () => void;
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
  exporting?: boolean;
  onExport?: () => void;
  onToggle: (enabled: boolean) => void;
  onReload: () => void;
  onUpgrade: () => void;
  onUninstall: () => void;
}

export const ExtensionDetail = (props: ExtensionDetailProps) => {
  const {
    extension,
    releasedAt,
    projectId,
    metadata,
    diagnostics,
    unavailableHarnesses = [],
    onConfigure,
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
    onToggle,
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
  const issues = failed ? diagnostics.filter((issue) => issue.metadata?.liveSourcePath) : diagnostics;
  const hasErrorDiagnostics = issues.some((diagnostic) => diagnostic.severity === "error");

  const git = extension.gitSource;
  return (
    <PageContentLayout
      testId="extension-detail"
      header={
        <ExtensionDetailHeader extension={extension} version={extension.version} releasedAt={releasedAt}>
          {unavailableHarnesses.length > 0 && (
            <ExtensionHealthPopover
              extension={extension}
              diagnostics={diagnostics}
              unavailableHarnesses={unavailableHarnesses}
              upgrading={changingSource}
              onUpgrade={onUpgrade}
            />
          )}
          {onConfigure && !failed && (
            <Button
              data-extension-action="configure"
              size="sm"
              variant="outline"
              onClick={onConfigure}
              disabled={changingSource}
            >
              <SlidersHorizontal size={12} />
              {t("projectSettings.extensionsPanel.detail.configure")}
            </Button>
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
          <InstallationMenu
            disabled={changingSource}
            restricted={Boolean(extension.sourceRestriction)}
            exporting={props.exporting}
            onExport={props.onExport}
            onUninstall={onUninstall}
          />
        </ExtensionDetailHeader>
      }
    >
      <Stack gap="xl" px={{ base: "md", md: "xl" }}>
        <Stack gap="sm" _empty={{ display: "none" }}>
          <ExtensionActionFeedback
            action={toggleAction}
            onDismiss={onDismissToggle}
            onRetry={onRetryToggle}
            retryDisabled={changingSource || Boolean(extension.choiceRestriction)}
          />
          {actionFeedback}
          <ExtensionManagementNotice extension={extension} />
          {extension.description && (
            <Text overflowWrap="anywhere" textStyle="paragraph/M/regular" color="fg.muted">
              {extension.description}
            </Text>
          )}

          {showReload && (
            <Text textStyle="label/XS" color="fg.muted" data-testid="extension-reload-hint">
              {t("projectSettings.extensionsPanel.reload.hint")}
            </Text>
          )}

          {failed && <ExtensionDetailHealth extension={extension} upgrading={changingSource} onUpgrade={onUpgrade} />}

          {issues.length > 0 && (
            <AlertMessage
              status={hasErrorDiagnostics ? "error" : "warning"}
              title={t("projectSettings.extensionsPanel.health.issues", { count: issues.length })}
              data-testid="extension-detail-issues"
            >
              {issues.slice(0, 4).map((diagnostic, index) => (
                <Text key={`${diagnostic.code}-${index}`} textStyle="label/XS">
                  {diagnostic.code}: {diagnostic.message}
                </Text>
              ))}
            </AlertMessage>
          )}
        </Stack>
        <ProjectAccess
          metadata={metadata}
          extensionId={extension.extensionId}
          environment={extension.processEnvironment}
        />
        <ExtensionContributions
          resolveString={resolveString}
          workbench={extension.enabled ? props.workbench : undefined}
          metadata={metadata}
          extensionId={extension.extensionId}
        />

        <SourceDetails
          extensionId={extension.extensionId}
          scope={extension.scope}
          registry={extension.visibility === "public" ? props.registry : undefined}
          linkedFolder={extension.linkedFolder}
          folder={extension.sourcePath}
          git={git && `${git.url} · ${git.path} · ${git.commit}`}
        />
      </Stack>
    </PageContentLayout>
  );
};
