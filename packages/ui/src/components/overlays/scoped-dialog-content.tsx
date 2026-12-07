import { DialogContent } from "@ui-sdk/react/dialog";
import { type ComponentProps, type RefObject, useRef } from "react";
import { PortalContainerContext } from "../../utils/portal-container";
import { useUiPortalContainer } from "../../utils/ui-scope";

type ScopedDialogContentProps = Omit<ComponentProps<typeof DialogContent>, "ref"> & {
  contentRef?: RefObject<HTMLDivElement | null>;
};

/** A dialog owns its nested menus and popovers, including in an embedded workbench. */
export const ScopedDialogContent = ({ children, contentRef, container, ...props }: ScopedDialogContentProps) => {
  const parent = useUiPortalContainer();
  const local = useRef<HTMLDivElement>(null);
  const own = contentRef ?? local;
  return (
    <PortalContainerContext value={own}>
      <DialogContent {...props} ref={own} container={container ?? parent}>
        {children}
      </DialogContent>
    </PortalContainerContext>
  );
};
