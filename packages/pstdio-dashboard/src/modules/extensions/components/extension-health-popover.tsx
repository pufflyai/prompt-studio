import { Button, Popover, Portal } from "@chakra-ui/react";
import type { ExtensionDiagnostic, ProjectExtensionInstance } from "@pstdio/sdk/api";
import { CopyButton } from "@pstdio/ui";
import { ArrowUpCircle, CircleAlert, TriangleAlert } from "lucide-react";
import type { AgentInfo } from "pstdio-api-contracts";
import { useTranslation } from "react-i18next";
import { BusyButton } from "../../../shared/components/busy-button";
import { loadErrorClipboardText, loadErrorField } from "./extension-load-error";

export interface ExtensionHealthPopoverProps {
  extension: ProjectExtensionInstance;
  diagnostics: ExtensionDiagnostic[];
  unavailableHarnesses?: AgentInfo[];
  upgrading?: boolean;
  onUpgrade?: () => void;
}

export const ExtensionHealthPopover = (props: ExtensionHealthPopoverProps) => {
  const { extension, diagnostics, unavailableHarnesses = [], upgrading, onUpgrade } = props;
  const { t } = useTranslation("projects");

  // Red is reserved for a real load failure; a loaded extension's diagnostics are
  // surfaced as issues, whatever their severity.
  const failed = extension.status === "error";
  const issues = diagnostics.filter((diagnostic) => diagnostic.severity !== "info");
  const count = issues.length + unavailableHarnesses.length + (failed ? 1 : 0);
  const errorCode = loadErrorField(extension.lastError, "code");
  const errorTitle =
    errorCode === "extension_manifest_unsupported_api_version"
      ? t("projectSettings.extensionsPanel.health.incompatibleVersions")
      : errorCode;

  if (count === 0) return null;

  const palette = failed ? "fg.error" : "fg.warning";

  return (
    <Popover.Root positioning={{ placement: "bottom-end" }}>
      <Popover.Trigger asChild>
        <Button
          variant="ghost"
          size="2xs"
          color={palette}
          gap="2xs"
          data-testid="extension-health-trigger"
          aria-label={t("projectSettings.extensionsPanel.health.triggerAriaLabel", { name: extension.displayName })}
        >
          <span aria-hidden="true" className="dashboard-icon" style={{ width: 14, height: 14, flexShrink: 0 }}>
            {failed ? <CircleAlert /> : <TriangleAlert />}
          </span>
          <p className="dashboard-mono-caption">{count}</p>
        </Button>
      </Popover.Trigger>
      <Portal>
        <Popover.Positioner>
          <Popover.Content width="320px" data-testid="extension-health-popover">
            <Popover.Body padding="0">
              <div className="dashboard-stack" style={{ gap: 0 }}>
                <div
                  className="dashboard-row"
                  style={{
                    gap: "var(--pstdio-space-md)",
                    paddingInline: "var(--pstdio-space-xl)",
                    paddingBlock: "var(--pstdio-space-lg)",
                    borderBottomWidth: "1px",
                    borderBottomStyle: "solid",
                    borderColor: "var(--pstdio-border-subtle)",
                  }}
                >
                  <span
                    aria-hidden="true"
                    className="dashboard-icon"
                    style={{ width: 14, height: 14, flexShrink: 0, color: palette }}
                  >
                    {failed ? <CircleAlert /> : <TriangleAlert />}
                  </span>
                  <p className="dashboard-label-small" style={{ fontWeight: 500 }}>
                    {failed
                      ? t("projectSettings.extensionsPanel.health.failedToLoad")
                      : t("projectSettings.extensionsPanel.health.issues", { count })}
                  </p>
                  {extension.lastLoadedAt && (
                    <p
                      className="dashboard-label-caption"
                      style={{ color: "var(--pstdio-fg-disabled)", marginLeft: "auto" }}
                    >
                      {t("projectSettings.extensionsPanel.health.lastLoaded", {
                        time: new Date(extension.lastLoadedAt).toLocaleTimeString(),
                      })}
                    </p>
                  )}
                </div>

                <div
                  className="dashboard-stack"
                  style={{
                    gap: "var(--pstdio-space-xs)",
                    paddingInline: "var(--pstdio-space-xl)",
                    paddingBlock: "var(--pstdio-space-lg)",
                  }}
                >
                  {failed && (
                    <>
                      {errorTitle && (
                        <p className="dashboard-mono-caption" style={{ color: "var(--pstdio-fg-error)" }}>
                          {errorTitle}
                        </p>
                      )}
                      <p className="dashboard-label-caption" style={{ color: "var(--ui-muted-foreground)" }}>
                        {loadErrorField(extension.lastError, "message") ??
                          t("projectSettings.extensionsPanel.health.unknownError")}
                      </p>
                    </>
                  )}
                  {issues.slice(0, 4).map((diagnostic, index) => (
                    <p
                      key={`${diagnostic.code}-${index}`}
                      className="dashboard-label-caption"
                      style={{ color: "var(--ui-muted-foreground)" }}
                    >
                      {diagnostic.code}: {diagnostic.message}
                    </p>
                  ))}
                  {unavailableHarnesses.map((harness) => (
                    <div key={harness.id} className="dashboard-stack" style={{ gap: 0, minWidth: 0 }}>
                      <p
                        className="dashboard-label-caption"
                        style={{ color: "var(--ui-muted-foreground)", wordBreak: "break-word" }}
                      >
                        {harness.name} is unavailable
                      </p>
                      {harness.availability.reason && (
                        <p
                          className="dashboard-label-caption"
                          style={{
                            color: "var(--ui-muted-foreground)",
                            whiteSpace: "pre-wrap",
                            wordBreak: "break-word",
                          }}
                        >
                          {harness.availability.reason}
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                {failed && (
                  <div
                    className="dashboard-row"
                    style={{
                      gap: "var(--pstdio-space-md)",
                      paddingInline: "var(--pstdio-space-xl)",
                      paddingBlock: "var(--pstdio-space-lg)",
                      borderTopWidth: "1px",
                      borderTopStyle: "solid",
                      borderColor: "var(--pstdio-border-subtle)",
                    }}
                  >
                    {extension.canUpgrade && onUpgrade && (
                      <BusyButton
                        onClick={onUpgrade}
                        data-testid="extension-health-upgrade"
                        data-size="xs"
                        data-variant="solid"
                        busy={upgrading}
                      >
                        <ArrowUpCircle size={12} />
                        {t("projectSettings.extensionsPanel.upgrade.action")}
                      </BusyButton>
                    )}
                    <CopyButton
                      size="2xs"
                      text={() => loadErrorClipboardText(extension.lastError)}
                      label={t("projectSettings.extensionsPanel.health.copyError")}
                      data-testid="extension-copy-error"
                    />
                  </div>
                )}
              </div>
            </Popover.Body>
          </Popover.Content>
        </Popover.Positioner>
      </Portal>
    </Popover.Root>
  );
};
