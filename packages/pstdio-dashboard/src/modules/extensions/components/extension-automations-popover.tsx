import type { WorkbenchExtensionAutomationRecord } from "@pstdio/sdk/api";
import { PopoverHeader, ScrollArea, Switch, useScopedPopover } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { Timer } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { useActionError } from "@/shared/components/use-action-error";
import { createExtensionStringResolver } from "@/shared/extensions/extension-localization";

export interface ExtensionAutomationsPopoverProps {
  projectId?: string;
  automations: WorkbenchExtensionAutomationRecord[];
  togglingAutomation?: boolean;
  onToggleAutomation: (automation: WorkbenchExtensionAutomationRecord, enabled: boolean) => Promise<unknown>;
}

export const ExtensionAutomationsPopover = (props: ExtensionAutomationsPopoverProps) => {
  const { automations, togglingAutomation = false, onToggleAutomation } = props;
  const resolveString = createExtensionStringResolver(getRuntimeCollections(), props.projectId);
  const { t } = useTranslation("projects");
  const { showError, errorNotice, clearError } = useActionError();
  const { popover, contentRef } = useScopedPopover();

  const handleToggle = async (automation: WorkbenchExtensionAutomationRecord, enabled: boolean) => {
    clearError();
    try {
      await onToggleAutomation(automation, enabled);
    } catch (error) {
      showError({ title: error instanceof Error ? error.message : String(error) });
    }
  };

  if (automations.length === 0) return null;

  const enabledCount = automations.filter((automation) => automation.enabled).length;

  return (
    <Popover {...popover}>
      <PopoverTrigger
        render={
          <SdkButton
            data-variant="ghost"
            data-size="xs"
            data-testid="extension-automations-trigger"
            aria-label={t("projectSettings.extensionsPanel.automations.listStatus", {
              enabled: enabledCount,
              count: automations.length,
            })}
            style={{ color: "var(--pstdio-fg-disabled)", gap: "var(--pstdio-space-xs)" }}
          >
            <Timer aria-hidden="true" style={{ width: 14, height: 14, flexShrink: 0 }} />
            <p className="dashboard-mono-caption">
              {enabledCount}/{automations.length}
            </p>
          </SdkButton>
        }
      />
      <PopoverContent
        ref={contentRef}
        side="bottom"
        align="end"
        data-testid="extension-automations-popover"
        style={{
          width: "var(--pstdio-filter-width)",
          maxWidth: "calc(100vw - var(--pstdio-space-xl) * 2)",
          maxHeight: "min(var(--pstdio-filter-height), var(--available-height))",
          display: "flex",
          flexDirection: "column",
          padding: 0,
        }}
      >
        <PopoverHeader
          icon={<Timer />}
          title={<PopoverTitle>{t("projectSettings.extensionsPanel.automations.title")}</PopoverTitle>}
        />
        <div className="dashboard-stack" style={{ position: "relative", minHeight: 0, flex: 1 }}>
          <ScrollArea viewportProps={{ style: { minHeight: 0, flex: 1 } }} style={{ flex: 1, minHeight: 0 }}>
            <div
              className="dashboard-stack"
              style={{ gap: "var(--pstdio-space-lg)", padding: "var(--pstdio-space-lg)" }}
            >
              {automations.map((automation) => (
                <div
                  key={automation.id}
                  className="dashboard-row"
                  style={{
                    gap: "var(--pstdio-space-xl)",
                    paddingInline: "var(--pstdio-space-lg)",
                    paddingBlock: "var(--pstdio-space-md)",
                  }}
                >
                  <div className="dashboard-stack" style={{ gap: 0, flex: "1", minWidth: 0 }}>
                    <p
                      className="dashboard-label-small"
                      style={{
                        fontWeight: 400,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {resolveString(automation.title, automation.extensionId)}
                    </p>
                    <p
                      className="dashboard-mono-caption"
                      style={{
                        color: "var(--pstdio-fg-disabled)",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {t("projectSettings.extensionsPanel.automations.cron", { cron: automation.cron })}
                    </p>
                  </div>
                  <Switch
                    size="sm"
                    checked={automation.enabled}
                    disabled={togglingAutomation}
                    onCheckedChange={(details) => void handleToggle(automation, details.checked)}
                    aria-label={t("projectSettings.extensionsPanel.automations.toggleAriaLabel", {
                      name: resolveString(automation.title, automation.extensionId),
                    })}
                  />
                </div>
              ))}
            </div>
          </ScrollArea>
          {errorNotice}
        </div>
      </PopoverContent>
    </Popover>
  );
};
