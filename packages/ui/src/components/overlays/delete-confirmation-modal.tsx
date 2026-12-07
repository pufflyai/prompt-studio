import { Button } from "@ui-sdk/react/button";
import { Dialog, DialogBackdrop, DialogDescription, DialogTitle } from "@ui-sdk/react/dialog";
import { X } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useUiPortalContainer } from "@/utils/ui-scope";
import { useScopedOpen } from "@/utils/use-scoped-open";
import { ScopedDialogContent } from "./scoped-dialog-content";
import "./delete-confirmation-modal.css";

interface DeleteConfirmationModalProps {
  open: boolean;
  onClose: () => void;
  onDelete: () => void | Promise<void>;
  headline?: string;
  notificationText?: string;
  buttonText?: string;
  confirmDisabled?: boolean;
  /** Extra controls rendered below the message, e.g. an opt-in checkbox. */
  children?: ReactNode;
}

export type { DeleteConfirmationModalProps };

export const DeleteConfirmationModal = (props: DeleteConfirmationModalProps) => {
  const [isDeleting, setIsDeleting] = useState(false);
  const { headline, buttonText, notificationText, onDelete, open, onClose, children, confirmDisabled } = props;

  const container = useUiPortalContainer();
  const scoped = useScopedOpen({
    open,
    onOpenChange: ({ open }: { open: boolean }) => {
      if (!open && !isDeleting) onClose();
    },
  });

  const handleDelete = async () => {
    if (isDeleting || confirmDisabled) return;
    setIsDeleting(true);

    try {
      await onDelete();
      onClose();
    } catch {
      // Errors surface through parent state.
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <Dialog
      container={container}
      open={scoped.open}
      closeOnOutsidePress={false}
      onOpenChange={(open, details) => {
        if (isDeleting) details.cancel();
        else scoped.onOpenChange?.({ open });
      }}
    >
      <DialogBackdrop />
      <ScopedDialogContent className="delete-confirmation" initialFocus="[data-cancel]">
        <header>
          <DialogTitle>{headline}</DialogTitle>
          <Button data-variant="ghost" data-size="sm" aria-label="Close dialog" disabled={isDeleting} onClick={onClose}>
            <X aria-hidden size={14} />
          </Button>
        </header>
        <div className="delete-confirmation-body">
          {notificationText && <DialogDescription>{notificationText}</DialogDescription>}
          {children}
        </div>
        <footer>
          <Button data-cancel="" data-variant="ghost" onClick={onClose} disabled={isDeleting}>
            Close
          </Button>
          <Button
            data-variant="destructive"
            aria-busy={isDeleting}
            disabled={isDeleting || confirmDisabled}
            onClick={handleDelete}
          >
            {buttonText}
          </Button>
        </footer>
      </ScopedDialogContent>
    </Dialog>
  );
};
