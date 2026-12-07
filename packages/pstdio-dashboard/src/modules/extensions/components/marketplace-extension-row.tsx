import type { MarketplaceExtension } from "@pstdio/sdk/api";
import { Download } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ExtensionActionButton } from "./extension-action-button";
import type { ExtensionActionState } from "./extension-action-feedback";
import { ExtensionIcon } from "./extension-icon";
import { ExtensionAuthorBadge } from "./extension-labels";

interface MarketplaceExtensionRowProps {
  extension: MarketplaceExtension;
  rowRef?: (node: HTMLButtonElement | null) => void;
  action?: ExtensionActionState;
  onDismissAction?: (action: ExtensionActionState) => void;
  onRetryAction?: () => void;
  onInstall: () => void;
  onOpen: () => void;
}

export const MarketplaceExtensionRow = (props: MarketplaceExtensionRowProps) => {
  const { extension, action, onDismissAction, onRetryAction, onInstall, onOpen } = props;
  const { t } = useTranslation("projects");

  return (
    <div className="extension-list-row" data-testid="marketplace-extension-entry">
      <button
        type="button"
        className="extension-row-open"
        ref={props.rowRef}
        aria-label={extension.displayName}
        onClick={onOpen}
      />
      <div
        className="dashboard-row"
        style={{
          justifyContent: "center",
          width: "calc(var(--ui-spacing) * 9)",
          height: "calc(var(--ui-spacing) * 9)",
          flexShrink: "0",
          borderWidth: "1px",
          borderStyle: "solid",
          borderColor: "var(--pstdio-border-subtle)",
          borderRadius: "var(--ui-radius)",
          backgroundColor: "var(--pstdio-surface-subtle)",
          color: "var(--pstdio-fg-disabled)",
        }}
      >
        <ExtensionIcon name={extension.icon} />
      </div>
      <div className="extension-list-copy">
        <p
          className="dashboard-label-small"
          style={{ fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
        >
          {extension.displayName}
        </p>
        <p
          className="dashboard-label-caption"
          style={{
            color: "var(--ui-muted-foreground)",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          {extension.description}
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
          {extension.publisher ? `${extension.publisher} · ` : ""}
          {extension.origin.url}@{extension.origin.ref}#{extension.origin.path}
        </p>
      </div>
      <div className="extension-list-author">
        <ExtensionAuthorBadge author={extension.author} />
      </div>
      <div className="extension-list-spacer" />
      <div data-row-action="">
        <ExtensionActionButton
          variant="outline"
          size="2xs"
          icon={<Download />}
          action={action}
          onAction={onInstall}
          onDismiss={onDismissAction}
          onRetry={onRetryAction}
          data-testid="marketplace-extension-install"
        >
          {t("projectSettings.extensionsPanel.marketplace.install")}
        </ExtensionActionButton>
      </div>
    </div>
  );
};
