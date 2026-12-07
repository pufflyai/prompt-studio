import { Switch } from "@pstdio/ui";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { Spinner } from "../../../shared/components/spinner";
import type { ExtensionActionState } from "./extension-action-feedback";

interface ExtensionToggleProps {
  name: string;
  enabled: boolean;
  action?: ExtensionActionState;
  disabled?: boolean;
  onToggle: (enabled: boolean) => void;
}

export const ExtensionToggle = (props: ExtensionToggleProps) => {
  const { name, enabled, action, disabled, onToggle } = props;
  const { t } = useTranslation("projects");
  const control = useRef<HTMLButtonElement>(null);
  const restoreFocus = useRef(false);
  const loading = action?.status === "running";
  useEffect(() => {
    if (!restoreFocus.current || disabled || loading) return;
    const element = control.current;
    if (!element || (element.getAttribute("aria-checked") === "true") !== enabled || !element.getClientRects().length)
      return;
    restoreFocus.current = false;
    // Disabling a saving switch moves browser focus to the document. Restore that
    // keyboard position, while respecting a move to another control during the save.
    const active = element.ownerDocument.activeElement;
    if (active === element.ownerDocument.body || active === element) element.focus();
  }, [disabled, loading, enabled]);
  const spinner = loading && (
    <Spinner aria-hidden="true" data-testid="extension-toggle-spinner" style={{ fontSize: 12 }} />
  );

  return (
    <>
      <Switch
        ref={control}
        size="sm"
        checked={action?.enabled ?? enabled}
        onCheckedChange={(details) => {
          restoreFocus.current = control.current?.ownerDocument.activeElement === control.current;
          onToggle(details.checked);
        }}
        disabled={disabled || loading}
        aria-label={t("projectSettings.extensionsPanel.toggleAriaLabel", { name })}
        aria-busy={loading || undefined}
        thumbLabel={spinner ? { on: spinner, off: spinner } : undefined}
      />
      <span role="status" className="dashboard-visually-hidden">
        {loading ? action.label : undefined}
      </span>
    </>
  );
};
