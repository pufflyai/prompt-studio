import { Dialog, DialogContent } from "@ui-sdk/react/dialog";
import type { ComponentProps } from "react";

interface SearchDialogProps extends Omit<ComponentProps<typeof Dialog>, "onOpenChange"> {
  query: string;
  onClearQuery: () => void;
  onOpenChange: (open: boolean) => void;
  /** Return true when the current search mode handles Escape. */
  onEscape?: () => boolean;
}

export const SearchDialog = (props: SearchDialogProps) => {
  const { query, onClearQuery, onOpenChange, onEscape, ...dialogProps } = props;

  return (
    <Dialog
      {...dialogProps}
      onOpenChange={(open, details) => {
        if (!open && details.reason === "escape-key") {
          if (onEscape?.()) {
            details.cancel();
            return;
          }
          if (query.length > 0) {
            details.cancel();
            onClearQuery();
            return;
          }
        }
        onOpenChange(open);
      }}
    />
  );
};

type SearchDialogSurfaceProps = Omit<ComponentProps<typeof DialogContent>, "className"> & {
  className?: string;
};

export const SearchDialogSurface = ({ className, ...props }: SearchDialogSurfaceProps) => (
  <DialogContent {...props} className={className ? `pstdio-search-surface ${className}` : "pstdio-search-surface"} />
);
