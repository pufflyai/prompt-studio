import { Popover, Portal } from "@chakra-ui/react";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { CircleAlert } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import type { ExtensionActionState } from "./extension-action-feedback";

export const ExtensionConflictPopover = ({
  action,
  onResolve,
}: {
  action: ExtensionActionState;
  onResolve?: () => void;
}) => {
  const { t } = useTranslation("projects");
  const [open, setOpen] = useState(false);
  if (!action.localEditsConfirmed)
    return (
      <SdkButton data-size="xs" data-variant="outline" disabled={!onResolve} onClick={onResolve}>
        {t("projectSettings.extensionsPanel.upgrade.chooseVersion", "Choose version")}
      </SdkButton>
    );
  return (
    <Popover.Root open={open} onOpenChange={({ open }) => setOpen(open)} positioning={{ placement: "bottom-end" }}>
      <Popover.Trigger asChild>
        <SdkButton
          data-variant="ghost"
          data-size="xs"
          aria-label={t("projectSettings.extensionsPanel.upgrade.conflict", "Upgrade conflict")}
          data-testid="extension-upgrade-conflict"
          style={{ color: "var(--pstdio-fg-error)" }}
        >
          <CircleAlert />
        </SdkButton>
      </Popover.Trigger>
      <Portal>
        <Popover.Positioner>
          <Popover.Content width="320px">
            <Popover.Body>
              <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
                <p className="dashboard-label-small" style={{ fontWeight: 500 }}>
                  {action.label}
                </p>
                <p className="dashboard-label-caption" style={{ color: "var(--ui-muted-foreground)" }}>
                  {action.error}
                </p>
                <SdkButton
                  data-size="sm"
                  disabled={!onResolve}
                  onClick={() => {
                    setOpen(false);
                    onResolve?.();
                  }}
                  style={{ alignSelf: "start" }}
                >
                  {t("projectSettings.extensionsPanel.upgrade.resolve", "Resolve")}
                </SdkButton>
              </div>
            </Popover.Body>
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>
  );
};
