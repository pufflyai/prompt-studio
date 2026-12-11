import { ScopedPopover as Popover, Portal } from "@pstdio/ui";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

export const StatusReloadNotice = ({ children, onDismiss }: { children: ReactNode; onDismiss: () => void }) => {
  const { t } = useTranslation("projects");
  return (
    <Popover.Root
      open
      autoFocus={false}
      closeOnInteractOutside={false}
      onOpenChange={({ open }) => {
        if (!open) onDismiss();
      }}
      positioning={{ placement: "top", strategy: "fixed", hideWhenDetached: true }}
    >
      <Popover.Anchor position="absolute" inset="0" pointerEvents="none" />
      <Portal>
        <Popover.Positioner>
          <Popover.Content
            unstyled
            maxW="calc(100vw - 2rem)"
            aria-label={t("projectSettings.extensionsPanel.reload.extension")}
          >
            {children}
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>
  );
};
