import { Stack, Text } from "@chakra-ui/react";
import type { MarketplaceExtension, ProjectExtensionInstance } from "@pstdio/sdk/api";
import { LoadingState } from "@pstdio/ui";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { getApiClient } from "@/lib/api";
import { useAgents } from "@/shared/agents/use-agents";
import { usePendingExtensionSourceChanges } from "@/shared/extensions/use-extension-mutation";
import {
  useMarketplaceExtensionContributions,
  useProjectExtensionMetadata,
  useProjectExtensions,
} from "@/shared/extensions/use-project-extensions";
import { extensionLinkPath } from "@/shared/workbench/extension-link";
import type { WorkbenchPanelRenderInput } from "@/workbench/public/index";
import { useWorkbenchReadNotice } from "@/workbench/public/react";
import { AvailableExtensionDetail } from "./available-extension-detail";
import { marketplaceActionKey } from "./extension-actions";
import { ExtensionDetailContainer } from "./extension-detail-container";
import { catalogExtensionId, isIndividualExtension, listedExtensions } from "./extension-filters";
import { ExtensionReplacementConfirmation } from "./extension-replacement-confirmation";
import { extensionUpgradeAgentAvailable, openExtensionUpgradeAgentDraft } from "./extension-upgrade-agent-draft";
import { ExtensionUpgradeReviewDialog, type ReviewTarget } from "./extension-upgrade-review-dialog";
import { ExtensionsDetailLayout } from "./extensions-dialog-header";
import { ExtensionsPanelView } from "./extensions-panel-view";
import { useExtensionPanelActions } from "./use-extension-panel-actions";
import { useInstaller } from "./use-installer";

interface ExtensionsPanelProps {
  projectId: string | undefined;
  settingsInput: WorkbenchPanelRenderInput;
}

const selectedExtension = (id: string | undefined, kind: string) =>
  id?.startsWith(`${kind}:`) ? id.slice(kind.length + 1) : null;

const findSelection = (
  selection: string | undefined,
  extensions: ProjectExtensionInstance[],
  marketplace: MarketplaceExtension<true>[],
  installedIds: Record<string, string>,
) => {
  const linkedId = selectedExtension(selection, "extension");
  const catalogName = selectedExtension(selection, "marketplace");
  const instanceId =
    selectedExtension(selection, "installed") ?? (catalogName && installedIds[marketplaceActionKey(catalogName)]);
  // A link names the extension, so prefer the copy this project uses.
  const linked = listedExtensions(extensions).filter((extension) => extension.extensionId === linkedId);
  return {
    selected:
      extensions.find((extension) => extension.id === instanceId && isIndividualExtension(extension)) ??
      linked.find((extension) => extension.enabled) ??
      linked[0],
    selectedMarketplace: marketplace.find(
      (extension) =>
        (linkedId ? catalogExtensionId(extension) === linkedId : extension.installName === catalogName) &&
        !extension.installed &&
        isIndividualExtension(extension),
    ),
  };
};

const useUpgradeReviewTarget = (
  projectId: string | undefined,
  extensions: ProjectExtensionInstance[] | undefined,
  actions: ReturnType<typeof useExtensionPanelActions>,
) => {
  const [reviewTarget, setReviewTarget] = useState<ReviewTarget | null>(null);
  const retryOrReview = (id: string, upgrade = false) => {
    if (!projectId) return;
    const extension = extensions?.find((entry) => entry.id === id);
    if (!extension) {
      if (!upgrade) actions.retry(id);
      return;
    }
    if (!extension.hasPublishedAlternative && !actions.actions[id]?.needsReview)
      return upgrade ? void actions.handleUpgrade(extension) : actions.retry(id);
    const load = getApiClient()
      .extensions.reviewUpgrade(projectId, id, { action: "begin" })
      .then(({ review }) => review);
    setReviewTarget({ extension, load });
  };
  return { reviewTarget, setReviewTarget, retryOrReview };
};

const ActiveExtensionUpgradeReview = ({
  projectId,
  reviewTarget,
  actions,
  settingsInput,
  close,
}: {
  projectId: string | undefined;
  reviewTarget: ReviewTarget | null;
  actions: ReturnType<typeof useExtensionPanelActions>;
  settingsInput: WorkbenchPanelRenderInput;
  close: () => void;
}) => {
  if (!projectId || !reviewTarget) return null;
  return (
    <ExtensionUpgradeReviewDialog
      projectId={projectId}
      target={reviewTarget}
      onClose={close}
      onApplied={() => actions.resolveConflict(reviewTarget.extension.id)}
      onCompose={
        extensionUpgradeAgentAvailable(settingsInput.workbench)
          ? async (review, instructions) => {
              const { workbench, instance } = settingsInput;
              const current = workbench.overlays.captureInvocation(instance.instanceId);
              await openExtensionUpgradeAgentDraft(
                settingsInput,
                projectId,
                reviewTarget.extension.id,
                review,
                instructions,
              );
              if (current?.()) workbench.overlays.closeOverlay(instance.instanceId);
            }
          : undefined
      }
    />
  );
};

export const ExtensionsPanel = (props: ExtensionsPanelProps) => {
  const { projectId, settingsInput } = props;
  const { t } = useTranslation("projects");
  const extensionsQuery = useProjectExtensions(projectId);
  useWorkbenchReadNotice(settingsInput.workbench, "extensions", {
    scope: projectId,
    visible: settingsInput.visible,
    waiting: extensionsQuery.isLoading,
    failed: Boolean(extensionsQuery.error),
  });
  const hasPendingSourceChange = usePendingExtensionSourceChanges(projectId);
  const sourceChangingIds = new Set(
    extensionsQuery.data?.extensions.filter(({ id }) => hasPendingSourceChange(id)).map(({ id }) => id),
  );
  const metadataQuery = useProjectExtensionMetadata(projectId);
  const agentsQuery = useAgents(projectId);
  const agents = projectId && agentsQuery.isSuccess ? agentsQuery.data : undefined;
  const actions = useExtensionPanelActions(projectId, extensionsQuery.data?.upgradeConcurrency);
  const { filters, setFilters } = actions;
  const installer = useInstaller(projectId, settingsInput.visible, actions);
  const { reviewTarget, setReviewTarget, retryOrReview } = useUpgradeReviewTarget(
    projectId,
    extensionsQuery.data?.extensions,
    actions,
  );
  const { workbench, instance } = settingsInput;
  const selection = instance.resource?.id;
  const returnFocus = useRef<string | undefined>(selection);
  const focusTargets = useRef(new Map<string, HTMLElement>());
  const resolveInstanceId = selectedExtension(selection, "resolve");
  const linkedExtensionId = selectedExtension(selection, "extension");
  const openedResolution = useRef<string | null>(null);
  useEffect(() => {
    if (!resolveInstanceId) {
      openedResolution.current = null;
      return;
    }
    if (openedResolution.current === resolveInstanceId || !extensionsQuery.data || settingsInput.visible === false)
      return;
    if (!actions.actions[resolveInstanceId]?.needsReview) return;
    openedResolution.current = resolveInstanceId;
    retryOrReview(resolveInstanceId);
  }, [resolveInstanceId, extensionsQuery.data, settingsInput.visible, retryOrReview, actions.actions]);
  const current = workbench.overlays.captureInvocation(instance.instanceId);
  const openList = () => {
    if (current?.()) workbench.layout.updatePanel(instance.instanceId, { resource: null });
  };
  const openDetail = (id: string, label: string) => {
    workbench.layout.updatePanel(instance.instanceId, {
      viewId: instance.viewId,
      title: instance.title,
      resource: { type: "extension", extensionId: "pstdio", projectId, id, label },
    });
  };
  useEffect(() => {
    if (selection) {
      returnFocus.current = selection;
      return;
    }
    const requested = returnFocus.current;
    if (!requested || !extensionsQuery.data || settingsInput.visible === false) return;
    const catalogName = selectedExtension(requested, "marketplace");
    const installedId =
      catalogName &&
      (actions.installedIds[marketplaceActionKey(catalogName)] ??
        extensionsQuery.data.extensions.find((extension) => extension.installName === catalogName)?.id);
    const target =
      focusTargets.current.get(installedId ? `installed:${installedId}` : requested) ??
      focusTargets.current.get("search");
    if (!target?.getClientRects().length) return;
    target.focus();
    if (target.ownerDocument.activeElement === target) returnFocus.current = undefined;
  }, [selection, settingsInput.visible, actions.installedIds, extensionsQuery.data]);
  const registerFocusTarget = (id: string, node: HTMLElement | null) => {
    if (node) focusTargets.current.set(id, node);
    else focusTargets.current.delete(id);
  };
  const replacementDialog = settingsInput.visible !== false && (
    <>
      <ExtensionReplacementConfirmation
        replacement={actions.replacement}
        onClose={() => actions.setReplacement(null)}
      />
      <ActiveExtensionUpgradeReview
        projectId={projectId}
        reviewTarget={reviewTarget}
        actions={actions}
        settingsInput={settingsInput}
        close={() => {
          setReviewTarget(null);
          if (resolveInstanceId) openList();
        }}
      />
    </>
  );
  const extensions = extensionsQuery.data?.extensions ?? [];
  const marketplace = extensionsQuery.data?.marketplace ?? [];
  const { selected, selectedMarketplace } = findSelection(selection, extensions, marketplace, actions.installedIds);

  const marketplaceContributions = useMarketplaceExtensionContributions(projectId, selectedMarketplace?.installName);

  const findingLinked =
    linkedExtensionId && !selected && !extensionsQuery.marketplaceReady && !extensionsQuery.marketplaceError;
  if (extensionsQuery.isLoading || findingLinked) {
    return <LoadingState />;
  }

  if (extensionsQuery.error) {
    return (
      <Stack padding="lg" gap="lg">
        <Text textStyle="paragraph/S/regular" color="fg.muted">
          {extensionsQuery.error instanceof Error
            ? extensionsQuery.error.message
            : t("projectSettings.extensionsPanel.loadError")}
        </Text>
      </Stack>
    );
  }

  if (selected) {
    const action = actions.actions[selected.id];
    return (
      <>
        {replacementDialog}
        <ExtensionsDetailLayout
          resource={instance.resource}
          onBack={openList}
          link={projectId && extensionLinkPath(projectId, selected.extensionId)}
        >
          <ExtensionDetailContainer
            registry={marketplace.find((item) => item.registry?.extensionId === selected.extensionId)?.registry}
            projectId={projectId}
            onBack={openList}
            extension={selected}
            metadata={metadataQuery.data}
            agents={agents}
            settingsInput={settingsInput}
            action={action}
            sourceChanging={sourceChangingIds.has(selected.id)}
            onUpgrade={() => retryOrReview(selected.id, true)}
            onToggle={(enabled) => void actions.handleToggle(selected, enabled)}
            onDismissAction={(expected) => actions.dismiss(selected.id, expected)}
            onRetryAction={() => retryOrReview(selected.id)}
          />
        </ExtensionsDetailLayout>
      </>
    );
  }

  if (selectedMarketplace) {
    return (
      <>
        {replacementDialog}
        <ExtensionsDetailLayout
          resource={instance.resource}
          onBack={openList}
          link={projectId && extensionLinkPath(projectId, catalogExtensionId(selectedMarketplace))}
        >
          <AvailableExtensionDetail
            extension={selectedMarketplace}
            metadata={marketplaceContributions.data}
            releaseUnavailable={marketplaceContributions.releaseUnavailable}
            contributionsError={
              marketplaceContributions.error instanceof Error ? marketplaceContributions.error.message : undefined
            }
            loadingContributions={marketplaceContributions.isLoading}
            action={actions.actions[marketplaceActionKey(selectedMarketplace.installName)]}
            onDismissAction={(expected) =>
              actions.dismiss(marketplaceActionKey(selectedMarketplace.installName), expected)
            }
            onRetryAction={() => actions.retry(marketplaceActionKey(selectedMarketplace.installName))}
            onInstall={() => void actions.handleInstall(selectedMarketplace)}
          />
        </ExtensionsDetailLayout>
      </>
    );
  }

  return (
    <>
      {replacementDialog}
      <ExtensionsPanelView
        // A link to an extension that isn't available here shows its empty search.
        filters={linkedExtensionId ? { search: linkedExtensionId } : filters}
        onFiltersChange={(next) => {
          if (linkedExtensionId) openList();
          setFilters(next);
        }}
        rowRef={registerFocusTarget}
        searchRef={(node) => registerFocusTarget("search", node)}
        extensions={extensions}
        marketplace={marketplace}
        marketplaceReady={extensionsQuery.marketplaceReady}
        marketplaceError={extensionsQuery.marketplaceError}
        onRetryMarketplace={extensionsQuery.retryMarketplace}
        diagnostics={metadataQuery.data?.diagnostics ?? []}
        harnesses={metadataQuery.isSuccess ? metadataQuery.data?.harnesses : undefined}
        agents={agents}
        actionStates={actions.actions}
        sourceChangingIds={sourceChangingIds}
        onDismissAction={actions.dismiss}
        onDismissBatch={actions.dismissBatch}
        onRetryAction={(id) => retryOrReview(id)}
        batch={actions.batch}
        onToggle={(extension, enabled) => void actions.handleToggle(extension, enabled)}
        onUpgrade={(extension) => retryOrReview(extension.id, true)}
        onOpen={(extension) => openDetail(`installed:${extension.id}`, extension.displayName)}
        onInstallMarketplace={(extension) => void actions.handleInstall(extension)}
        onOpenMarketplace={(extension) => openDetail(`marketplace:${extension.installName}`, extension.displayName)}
        onUpgradeAll={(upgradable) => void actions.handleUpgradeAll(upgradable)}
        onDropFolder={installer.drop}
        installMenu={installer.menu}
      />
      {installer.dialogs}
    </>
  );
};
