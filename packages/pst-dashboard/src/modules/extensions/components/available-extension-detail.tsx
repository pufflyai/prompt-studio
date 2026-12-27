import { Spinner, Stack, Text } from "@chakra-ui/react";
import type { MarketplaceExtension } from "@pstdio/sdk/api";
import { Download } from "lucide-react";
import type { MarketplaceExtensionMetadata } from "pst-api-contracts";
import { useTranslation } from "react-i18next";
import { PageContentLayout } from "@/shared/components/page-content-layout";
import { ExtensionActionButton } from "./extension-action-button";
import type { ExtensionActionState } from "./extension-action-feedback";
import { ExtensionContributions } from "./extension-contributions";
import { ExtensionDetailHeader } from "./extension-detail-header";
import { ProjectAccess, SourceDetails } from "./extension-source";

interface AvailableExtensionDetailProps {
  extension: MarketplaceExtension<true>;
  metadata: MarketplaceExtensionMetadata | undefined;
  contributionsError?: string;
  loadingContributions: boolean;
  action?: ExtensionActionState;
  onDismissAction?: (action: ExtensionActionState) => void;
  onRetryAction?: () => void;
  onInstall: () => void;
}

export const AvailableExtensionDetail = (props: AvailableExtensionDetailProps) => {
  const {
    extension,
    metadata,
    contributionsError,
    loadingContributions,
    action,
    onDismissAction,
    onRetryAction,
    onInstall,
  } = props;
  const { t } = useTranslation("projects");
  const extensionId =
    extension.extensionId ?? metadata?.extensions[0]?.id ?? extension.registry?.extensionId ?? extension.installName;
  const owner = metadata?.extensions[0];
  return (
    <PageContentLayout
      testId="available-extension-detail"
      header={
        <ExtensionDetailHeader
          extension={extension}
          version={owner?.version}
          releasedAt={contributionsError ? undefined : metadata?.publishedAt}
        >
          <ExtensionActionButton
            variant="primary"
            size="sm"
            icon={<Download />}
            action={action}
            onAction={onInstall}
            onDismiss={onDismissAction}
            onRetry={onRetryAction}
            data-testid="available-extension-install"
          >
            {t("projectSettings.extensionsPanel.marketplace.install")}
          </ExtensionActionButton>
        </ExtensionDetailHeader>
      }
    >
      <Stack gap="xl" px={{ base: "md", md: "xl" }}>
        {extension.description && (
          <Text textStyle="paragraph/M/regular" overflowWrap="anywhere" color="fg.muted">
            {extension.description}
          </Text>
        )}
        <ProjectAccess metadata={metadata} extensionId={owner?.id ?? extensionId} />
        {loadingContributions && <Spinner size="sm" />}
        {!loadingContributions && contributionsError && (
          <Text textStyle="label/XS" color="fg.muted">
            {contributionsError}
          </Text>
        )}
        {!loadingContributions && !contributionsError && (
          <ExtensionContributions
            metadata={metadata}
            preview={metadata?.preview}
            extensionId={metadata?.extensions[0]?.id ?? extensionId}
          />
        )}

        <SourceDetails
          extensionId={extensionId}
          registry={extension.registry}
          git={
            !extension.registry ? `${extension.origin.url}@${extension.origin.ref}#${extension.origin.path}` : undefined
          }
        />
      </Stack>
    </PageContentLayout>
  );
};
