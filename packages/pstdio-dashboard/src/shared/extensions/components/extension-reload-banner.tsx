import { Button } from "@chakra-ui/react";
import { ActionErrorSlot, AlertMessage } from "@pstdio/ui";

interface ExtensionReloadBannerProps {
  title: string;
  detail?: string;
  reloadLabel: string;
  pending?: boolean;
  reloaded?: boolean;
  onReload?: () => void;
  onDismiss: () => void;
}

export const ExtensionReloadBanner = ({
  title,
  detail,
  reloadLabel,
  pending,
  reloaded,
  onReload,
  onDismiss,
}: ExtensionReloadBannerProps) => (
  <ActionErrorSlot edge="top">
    <AlertMessage
      compact
      status={reloaded ? "success" : "error"}
      role={reloaded ? "status" : "alert"}
      title={title}
      onClose={onDismiss}
      dismissible={!pending}
      endElement={
        onReload && (
          <Button loading={pending} onClick={onReload}>
            {reloadLabel}
          </Button>
        )
      }
    >
      {detail}
    </AlertMessage>
  </ActionErrorSlot>
);
