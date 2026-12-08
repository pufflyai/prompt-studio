import { Dialog, DialogClose, DialogContent, DialogTitle } from "@ui-sdk/react/dialog";
import { X } from "lucide-react";
import type { ReactNode } from "react";
import { IconButtonTooltip } from "../../components/icon-button";
import { ToolbarSpacer, WorkbenchFooter, WorkbenchScroll, WorkbenchToolbar } from "./surfaces";

interface WorkbenchDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  contentLabel: string;
  className?: string;
  closeLabel?: string;
  size?: "compact";
  footer?: ReactNode;
  children: ReactNode;
}

export const WorkbenchDialog = ({
  open,
  onOpenChange,
  title,
  contentLabel,
  className,
  closeLabel = `Close ${title.toLowerCase()}`,
  size,
  footer,
  children,
}: WorkbenchDialogProps) => (
  <Dialog open={open} onOpenChange={onOpenChange}>
    <DialogContent
      className={className ? `pstdio-workbench-dialog ${className}` : "pstdio-workbench-dialog"}
      data-has-footer={footer ? "" : undefined}
      data-size={size}
    >
      <WorkbenchToolbar bordered>
        <DialogTitle>{title}</DialogTitle>
        <ToolbarSpacer />
        <IconButtonTooltip label={closeLabel}>
          <DialogClose data-size="xs" className="pstdio-action-quiet">
            <X aria-hidden="true" />
          </DialogClose>
        </IconButtonTooltip>
      </WorkbenchToolbar>
      <WorkbenchScroll label={contentLabel}>{children}</WorkbenchScroll>
      {footer && <WorkbenchFooter>{footer}</WorkbenchFooter>}
    </DialogContent>
  </Dialog>
);
