import { Button, Spinner } from "@chakra-ui/react";
import { AlertMessage } from "@pstdio/ui";

interface ExtensionReloadBannerProps {
  title: string;
  detail?: string;
  reloadLabel: string;
  dismissLabel?: string;
  pending?: boolean;
  reloaded?: boolean;
  onReload?: () => void;
  onDismiss: () => void;
}

export const ExtensionReloadBanner = ({
  title,
  detail,
  reloadLabel,
  dismissLabel = "Dismiss",
  pending,
  reloaded,
  onReload,
  onDismiss,
}: ExtensionReloadBannerProps) => {
  const action = reloaded ? onDismiss : onReload;
  return (
    <AlertMessage
      compact
      status={reloaded ? "success" : "error"}
      role={reloaded ? "status" : "alert"}
      title={title}
      onClose={onDismiss}
      closeLabel={dismissLabel}
      dismissible={!pending && !reloaded}
      endElement={
        action && (
          <Button
            aria-busy={pending || undefined}
            aria-disabled={pending || undefined}
            onClick={() => {
              if (!pending) action();
            }}
          >
            {pending && <Spinner size="xs" aria-hidden="true" />}
            {reloaded ? dismissLabel : reloadLabel}
          </Button>
        )
      }
    >
      {detail}
    </AlertMessage>
  );
};
