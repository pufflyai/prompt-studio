import { useUiPortalContainer } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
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
  const container = useUiPortalContainer();
  const { t } = useTranslation("projects");
  const [open, setOpen] = useState(false);
  if (!action.localEditsConfirmed)
    return (
      <SdkButton data-size="xs" data-variant="outline" disabled={!onResolve} onClick={onResolve}>
        {t("projectSettings.extensionsPanel.upgrade.chooseVersion", "Choose version")}
      </SdkButton>
    );
  return (
    <Popover container={container} open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        data-variant="ghost"
        data-size="xs"
        aria-label={t("projectSettings.extensionsPanel.upgrade.conflict", "Upgrade conflict")}
        data-testid="extension-upgrade-conflict"
        style={{ color: "var(--pstdio-fg-error)" }}
      >
        <CircleAlert />
      </PopoverTrigger>

      <PopoverContent side="bottom" align="end" style={{ width: "20rem", maxWidth: "100vw" }}>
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
      </PopoverContent>
    </Popover>
  );
};
