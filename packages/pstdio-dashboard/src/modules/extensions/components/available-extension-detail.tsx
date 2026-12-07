import type { MarketplaceExtension } from "@pstdio/sdk/api";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { Blocks, Download } from "lucide-react";
import { useTranslation } from "react-i18next";
import { PageContentLayout } from "@/shared/components/page-content-layout";
import type { DashboardExtensionMetadata } from "@/shared/extensions/types";
import { Spinner } from "../../../shared/components/spinner";
import { ExtensionActionButton } from "./extension-action-button";
import type { ExtensionActionState } from "./extension-action-feedback";
import { ExtensionContributions } from "./extension-contributions";
import { ExtensionIcon } from "./extension-icon";
import { ExtensionIdentity } from "./extension-identity";
import { ExtensionAuthorBadge } from "./extension-labels";

interface AvailableExtensionDetailProps {
  extension: MarketplaceExtension;
  metadata: DashboardExtensionMetadata | undefined;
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
  const origin = extension.registry
    ? `${extension.registry.url}/${extension.registry.extensionId}`
    : `${extension.origin.url}@${extension.origin.ref}#${extension.origin.path}`;

  return (
    <Tabs defaultValue="contributions" style={{ height: "100%", minHeight: 0 }}>
      <PageContentLayout
        testId="available-extension-detail"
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
              <div className="dashboard-row" style={{ gap: "var(--pstdio-space-xl)" }}>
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
                  <ExtensionIcon name={extension.icon} size="md" />
                </div>
                <div className="dashboard-stack" style={{ gap: 0, flex: "1", minWidth: 0 }}>
                  <p className="dashboard-label-heading" style={{ fontWeight: 600 }}>
                    {extension.displayName}
                  </p>
                  <ExtensionAuthorBadge author={extension.author} />
                  <ExtensionIdentity value={extensionId} />
                  <p
                    className="dashboard-mono-caption"
                    style={{
                      color: "var(--pstdio-fg-disabled)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {extension.publisher ? `${extension.publisher} · ` : ""}
                    {origin}
                  </p>
                </div>
                <ExtensionActionButton
                  variant="outline"
                  size="2xs"
                  icon={<Download />}
                  action={action}
                  onAction={onInstall}
                  onDismiss={onDismissAction}
                  onRetry={onRetryAction}
                  data-testid="available-extension-install"
                >
                  {t("projectSettings.extensionsPanel.marketplace.install")}
                </ExtensionActionButton>
              </div>

              <p className="dashboard-text-small" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
                {extension.description}
              </p>
            </div>
            <TabsList>
              <TabsTab value="contributions">
                <Blocks size={14} />
                {t("projectSettings.extensionsPanel.detail.tabs.contributions")}
              </TabsTab>
            </TabsList>
          </div>
        }
      >
        <TabsPanel value="contributions" keepMounted>
          <div
            className="dashboard-stack"
            style={{ gap: "var(--ui-spacing)", paddingInline: "var(--pstdio-space-2xl)" }}
          >
            {loadingContributions && <Spinner style={{ fontSize: 16 }} />}
            {!loadingContributions && contributionsError && (
              <p className="dashboard-label-caption" style={{ color: "var(--ui-muted-foreground)" }}>
                {contributionsError}
              </p>
            )}
            {!loadingContributions && !contributionsError && (
              <ExtensionContributions
                metadata={metadata}
                extensionId={metadata?.extensions[0]?.id ?? extensionId}
                automations={[]}
              />
            )}
          </div>
        </TabsPanel>
      </PageContentLayout>
    </Tabs>
  );
};
