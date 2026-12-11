import { Button, Spinner } from "@chakra-ui/react";
import { AlertMessage } from "@pstdio/ui";
import { useLayoutEffect, useRef } from "react";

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
}: ExtensionReloadBannerProps) => {
  const notice = useRef<HTMLDivElement>(null);
  const focusedReload = useRef(false);
  useLayoutEffect(() => {
    const alert = notice.current;
    if (!reloaded || !alert || !focusedReload.current) return;
    focusedReload.current = false;
    if (alert.ownerDocument.activeElement === alert.ownerDocument.body) alert.focus();
  }, [reloaded]);

  return (
    <AlertMessage
      ref={notice}
      tabIndex={-1}
      compact
      status={reloaded ? "success" : "error"}
      role={reloaded ? "status" : "alert"}
      title={title}
      onClose={onDismiss}
      dismissible={!pending}
      endElement={
        onReload && (
          <Button
            aria-busy={pending || undefined}
            aria-disabled={pending || undefined}
            onClick={(event) => {
              if (pending) return;
              focusedReload.current = event.currentTarget.ownerDocument.activeElement === event.currentTarget;
              onReload();
            }}
          >
            {pending && <Spinner size="xs" aria-hidden="true" />}
            {reloadLabel}
          </Button>
        )
      }
    >
      {detail}
    </AlertMessage>
  );
};
