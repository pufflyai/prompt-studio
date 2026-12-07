import { Button } from "@ui-sdk/react/button";
import { Dialog, DialogBackdrop, DialogContent, DialogDescription, DialogTitle } from "@ui-sdk/react/dialog";
import { useState } from "react";
import { useCloudContext } from "./cloud-context";

interface ConfirmLocalProps {
  open: boolean;
  onClose(): void;
  onConfirm(): void | Promise<void>;
  headline: string;
  notificationText: string;
  buttonText: string;
}

export const ConfirmLocal = (props: ConfirmLocalProps) => {
  const { open, onClose, onConfirm, headline, notificationText, buttonText } = props;
  const { t } = useCloudContext();
  const [pending, setPending] = useState(false);
  const confirm = async () => {
    if (pending) return;
    setPending(true);
    try {
      await onConfirm();
      onClose();
    } catch {
      // The settings view reports the operation error.
    } finally {
      setPending(false);
    }
  };

  return (
    <Dialog
      open={open}
      closeOnOutsidePress={false}
      onOpenChange={(next, details) => {
        if (pending) details.cancel();
        else if (!next) onClose();
      }}
    >
      <DialogBackdrop />
      <DialogContent className="cloud-confirm-local" initialFocus="[data-cancel]">
        <DialogTitle>{headline}</DialogTitle>
        <DialogDescription>{notificationText}</DialogDescription>
        <footer>
          <Button data-cancel="" data-variant="ghost" disabled={pending} onClick={onClose}>
            {t("actions.close", "Close")}
          </Button>
          <Button data-variant="destructive" aria-busy={pending || undefined} disabled={pending} onClick={confirm}>
            {buttonText}
          </Button>
        </footer>
      </DialogContent>
    </Dialog>
  );
};
