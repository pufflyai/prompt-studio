import { Button, Flex, HStack, Stack, Tabs, Text } from "@chakra-ui/react";
import type { ExtensionDiagnostic, ProjectExtensionInstance } from "@pstdio/sdk/api";
import { AlertMessage } from "@pstdio/ui";
import { Blocks, SlidersHorizontal } from "lucide-react";
import type { AgentInfo } from "pstdio-api-contracts";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { PageContentLayout } from "@/shared/components/page-content-layout";
import { createExtensionStringResolver } from "@/shared/extensions/extension-localization";
import type { DashboardExtensionMetadata } from "@/shared/extensions/types";
import type { WorkbenchCore } from "@/workbench/public/index";
import { ExtensionActionFeedback, type ExtensionActionState } from "./extension-action-feedback";
import { ExtensionContributions } from "./extension-contributions";
import { ExtensionDeleteSection } from "./extension-delete-section";
import { ExtensionDetailControls } from "./extension-detail-controls";
import { ExtensionDetailHealth } from "./extension-detail-health";
import { ExtensionExportSection } from "./extension-export-section";
import { ExtensionHealthPopover } from "./extension-health-popover";
import { ExtensionHostAccess, hasExtensionHostAccess } from "./extension-host-access";
import { ExtensionIcon } from "./extension-icon";
import { ExtensionAuthorBadge, ExtensionScopeBadge } from "./extension-labels";
import { ExtensionManagementNotice } from "./extension-management-notice";

export interface ExtensionDetailProps {
  projectId?: string;
  workbench?: WorkbenchCore;
  extension: ProjectExtensionInstance;
  metadata: DashboardExtensionMetadata | undefined;
  hasStaleEnvironmentGrant?: boolean;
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

const InstalledSource = ({ extension }: { extension: ProjectExtensionInstance }) => {
  const { t } = useTranslation("projects");
  return (
    <Stack gap="3xs">
      {extension.gitSource && (
        <Text textStyle="label/XS" fontFamily="mono" overflowWrap="anywhere">
          GitHub · {extension.gitSource.url} · {extension.gitSource.path} · {extension.gitSource.commit}
        </Text>
      )}
      <Text textStyle="label/XS" color="fg.subtle">
        {t("projectSettings.extensionsPanel.detail.sourcePath")}
      </Text>
      <Text
        textStyle="label/XS"
        fontFamily="mono"
        color="fg.muted"
        wordBreak="break-all"
        data-testid="extension-detail-source-path"
      >
        {extension.sourcePath}
      </Text>
    </Stack>
  );
};

export const ExtensionDetail = (props: ExtensionDetailProps) => {
  const {
    extension,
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
  const hasErrorDiagnostics = diagnostics.some((diagnostic) => diagnostic.severity === "error");
  const hostAccess = {
    projectId,
    extensionId: extension.extensionId,
    connections: metadata?.connections ?? [],
    showEnvironment: Boolean(extension.processEnvironment?.length || props.hasStaleEnvironmentGrant),
  };
  const hasHostAccess = hasExtensionHostAccess(hostAccess);
  const [tab, setTab] = useState("management");

  return (
    <Tabs.Root
      value={hasHostAccess ? tab : "contributions"}
      onValueChange={({ value }) => setTab(value)}
      size="sm"
      tray
      h="full"
      minH="0"
    >
      <PageContentLayout
        testId="extension-detail"
        header={
          <Stack gap="md">
            <Stack gap="md" paddingX="lg" paddingTop="lg">
              <HStack gap="md" alignItems="center" flexWrap="wrap">
                <Flex
                  alignItems="center"
                  justifyContent="center"
                  boxSize="11"
                  flexShrink="0"
                  borderWidth="1px"
                  borderColor="border.subtle"
                  borderRadius="sm"
                  bg="bg.subtle"
                >
                  <ExtensionIcon name={extension.icon} size="md" />
                </Flex>
                <Stack gap="0" flex="1" minW="0">
                  <Text textStyle="heading/M">{extension.displayName}</Text>
                  <HStack gap="sm" flexWrap="wrap">
                    <ExtensionAuthorBadge author={extension.author} />
                    <ExtensionScopeBadge scope={extension.scope} />
                  </HStack>
                  <Text textStyle="label/XS" fontFamily="mono" color="fg.subtle">
                    {extension.extensionId}
                    {extension.version ? ` · v${extension.version}` : ""}
                  </Text>
                </Stack>
                {unavailableHarnesses.length > 0 && (
                  <ExtensionHealthPopover
                    extension={extension}
                    diagnostics={diagnostics}
                    unavailableHarnesses={unavailableHarnesses}
                    upgrading={changingSource}
                    onUpgrade={onUpgrade}
                  />
                )}
                {onConfigure && !failed && extension.enabled && (
                  <Button size="2xs" variant="outline" onClick={onConfigure} disabled={changingSource}>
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
              </HStack>

              <ExtensionActionFeedback
                action={toggleAction}
                onDismiss={onDismissToggle}
                onRetry={onRetryToggle}
                retryDisabled={changingSource || Boolean(extension.choiceRestriction)}
              />
              {actionFeedback}
              <ExtensionManagementNotice extension={extension} />
              {extension.description && (
                <Text textStyle="paragraph/S/regular" color="fg.muted">
                  {extension.description}
                </Text>
              )}

              {showReload && (
                <Text textStyle="label/XS" color="fg.muted" data-testid="extension-reload-hint">
                  {t("projectSettings.extensionsPanel.reload.hint")}
                </Text>
              )}

              <InstalledSource extension={extension} />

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
                    <Text key={`${diagnostic.code}-${index}`} textStyle="label/XS">
                      {diagnostic.code}: {diagnostic.message}
                    </Text>
                  ))}
                </AlertMessage>
              )}
            </Stack>
            <Tabs.List>
              {hasHostAccess && (
                <Tabs.Trigger value="management">
                  <SlidersHorizontal size={14} />
                  {t("projectSettings.extensionsPanel.detail.tabs.management")}
                </Tabs.Trigger>
              )}
              <Tabs.Trigger value="contributions" onClick={() => setTab("contributions")}>
                <Blocks size={14} />
                {t("projectSettings.extensionsPanel.detail.tabs.contributions")}
              </Tabs.Trigger>
            </Tabs.List>
          </Stack>
        }
      >
        <Stack gap="lg">
          {hasHostAccess && (
            <Tabs.Content value="management">
              <Stack gap="lg" paddingX="lg">
                <ExtensionHostAccess {...hostAccess} />
              </Stack>
            </Tabs.Content>
          )}

          <Tabs.Content value="contributions">
            <Stack paddingX="lg">
              <ExtensionContributions
                resolveString={resolveString}
                workbench={props.workbench}
                metadata={metadata}
                extensionId={extension.extensionId}
              />
            </Stack>
          </Tabs.Content>
          {props.onExport && (
            <ExtensionExportSection exporting={props.exporting} disabled={changingSource} onExport={props.onExport} />
          )}
          <ExtensionDeleteSection
            scope={extension.scope}
            uninstalling={uninstalling}
            disabled={changingSource || Boolean(extension.sourceRestriction)}
            onUninstall={onUninstall}
          />
        </Stack>
      </PageContentLayout>
    </Tabs.Root>
  );
};
