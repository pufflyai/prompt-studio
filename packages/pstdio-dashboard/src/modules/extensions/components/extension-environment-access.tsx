import type { ExtensionProcessEnvironmentPermission } from "@pstdio/sdk/api";
import { AlertMessage, Checkbox } from "@pstdio/ui";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { BusyButton } from "../../../shared/components/busy-button";

export interface ExtensionEnvironmentAccessProps {
  permission: ExtensionProcessEnvironmentPermission;
  pending?: "grant" | "revoke";
  /** Local action feedback, shown beside the controls. */
  errorNotice?: ReactNode;
  onAllow: (names: string[]) => void;
  onRevoke: () => void;
}

const sameNames = (left: string[], right: string[]) =>
  left.length === right.length && left.every((name) => right.includes(name));

/**
 * Names an extension requests from the host environment and the person's grant. Never shows values.
 * The selection starts from the grant; callers remount it when the grant or source changes.
 */
export const ExtensionEnvironmentAccess = (props: ExtensionEnvironmentAccessProps) => {
  const { permission, pending, errorNotice, onAllow, onRevoke } = props;
  const { t } = useTranslation("projects");
  const { requested, granted, stale } = permission;
  const [selected, setSelected] = useState(granted);
  let statusKey = "allowed";
  if (granted.length === 0) statusKey = "notAllowed";
  else if (granted.length < requested.length) statusKey = "partlyAllowed";
  const busy = pending !== undefined;

  return (
    <div
      data-testid="extension-environment-access"
      className="dashboard-stack"
      style={{ gap: "var(--pstdio-space-lg)", position: "relative" }}
    >
      {errorNotice}
      <div className="dashboard-stack" style={{ gap: 0 }}>
        <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", justifyContent: "space-between" }}>
          <p className="dashboard-label-small" style={{ fontWeight: 500 }}>
            {t("projectSettings.extensionsPanel.environmentAccess.title")}
          </p>
          <p
            className="dashboard-label-caption"
            style={{ color: granted.length > 0 ? "var(--pstdio-fg-success)" : "var(--ui-muted-foreground)" }}
          >
            {t(`projectSettings.extensionsPanel.environmentAccess.${statusKey}`, {
              count: granted.length,
              total: requested.length,
            })}
          </p>
        </div>
        <p className="dashboard-text-caption" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
          {t("projectSettings.extensionsPanel.environmentAccess.description")}
        </p>
      </div>

      {stale && (
        <AlertMessage compact status="warning" title={t("projectSettings.extensionsPanel.environmentAccess.stale")} />
      )}

      <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
        {requested.map((name) => (
          <Checkbox
            key={name}
            size="sm"
            checked={selected.includes(name)}
            disabled={busy}
            onCheckedChange={({ checked }) =>
              setSelected((current) =>
                checked === true ? [...current, name] : current.filter((candidate) => candidate !== name),
              )
            }
          >
            <span className="dashboard-mono-caption">{name}</span>
          </Checkbox>
        ))}
      </div>

      <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}>
        <BusyButton
          onClick={() => onAllow(selected)}
          data-testid="extension-environment-allow"
          disabled={busy || selected.length === 0 || (!stale && sameNames(selected, granted))}
          data-size="xs"
          busy={pending === "grant"}
        >
          {t("projectSettings.extensionsPanel.environmentAccess.allow")}
        </BusyButton>
        <BusyButton
          onClick={onRevoke}
          data-testid="extension-environment-revoke"
          disabled={busy || (granted.length === 0 && !stale)}
          data-size="xs"
          data-variant="destructive"
          busy={pending === "revoke"}
        >
          {t("projectSettings.extensionsPanel.environmentAccess.revoke")}
        </BusyButton>
      </div>

      <p className="dashboard-text-caption" style={{ fontWeight: 400, color: "var(--ui-muted-foreground)" }}>
        {t("projectSettings.extensionsPanel.environmentAccess.fileAccess")}
      </p>
    </div>
  );
};
