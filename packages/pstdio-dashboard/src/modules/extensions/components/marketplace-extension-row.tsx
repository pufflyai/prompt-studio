import { Box, HStack, Stack } from "@chakra-ui/react";
import type { MarketplaceExtension } from "@pstdio/sdk/api";
import { Download } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ExtensionActionButton } from "./extension-action-button";
import type { ExtensionActionState } from "./extension-action-feedback";
import { ExtensionIcon } from "./extension-icon";
import { ExtensionAuthorBadge } from "./extension-labels";
import { wideExtensionPanel } from "./extension-layout";

interface MarketplaceExtensionRowProps {
  extension: MarketplaceExtension;
  rowRef?: (node: HTMLDivElement | null) => void;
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
    <HStack
      ref={props.rowRef}
      data-testid="marketplace-extension-entry"
      flexWrap="wrap"
      css={{ [wideExtensionPanel]: { flexWrap: "nowrap" } }}
      gap="md"
      paddingX="lg"
      paddingY="sm"
      borderBottomWidth="1px"
      borderColor="border.subtle"
      cursor="pointer"
      role="button"
      tabIndex={0}
      _hover={{ bg: "bg.subtle" }}
      onClick={(event) => {
        if (event.target instanceof Element && !event.target.closest("[data-row-action]")) onOpen();
      }}
      onKeyDown={(event) => {
        if (event.currentTarget !== event.target) return;
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onOpen();
        }
      }}
    >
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
      <Stack gap="0" flex="1" minW="0" flexBasis="60%" css={{ [wideExtensionPanel]: { flexBasis: "0" } }}>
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
      </Stack>
      <Box css={{ [wideExtensionPanel]: { width: "28" } }} maxW="full" minW="0">
        <ExtensionAuthorBadge author={extension.author} />
      </Box>
      <Box display="none" css={{ [wideExtensionPanel]: { display: "block", width: "28" } }} />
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
    </HStack>
  );
};
