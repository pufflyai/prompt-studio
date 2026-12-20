import { Box, HStack, Stack } from "@chakra-ui/react";
import { useScopedQuery } from "@pstdio/sdk/extensions/react";
import { EmptyState, ReadErrorRecovery, SettingsContentSkeleton, SettingsField, SettingsGroup } from "@pstdio/ui";
import { useTranslation } from "react-i18next";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { ExtensionIcon } from "@/shared/components/extension-icon";
import { useActionError } from "@/shared/components/use-action-error";
import { useProjectedAutomationPreferences } from "@/shared/extensions/automation-preferences";
import { createExtensionStringResolver } from "@/shared/extensions/extension-localization";
import { getProjectExtensionQueries } from "@/shared/extensions/project-extension-queries";
import { usePendingExtensionSourceChanges } from "@/shared/extensions/use-extension-mutation";
import {
  useProjectExtensionMetadata,
  useSetExtensionAutomationEnabled,
} from "@/shared/extensions/use-project-extensions";
import { type AutomationSettingsGroup, projectAutomationGroups } from "../data/automation-settings";

interface AutomationSettingsViewProps {
  groups: AutomationSettingsGroup[];
  onToggle: (change: { instanceId: string; automationId: string; enabled: boolean }) => Promise<unknown>;
}

interface AutomationFieldProps {
  group: AutomationSettingsGroup;
  row: AutomationSettingsGroup["automations"][number];
  onToggle: AutomationSettingsViewProps["onToggle"];
}

const AutomationField = ({ group, row, onToggle }: AutomationFieldProps) => {
  const { showError, clearError, errorNotice } = useActionError("below");
  const { t } = useTranslation("projects", { keyPrefix: "projectSettings.extensionsPanel.automations" });
  const describeSchedule = (cron: string) => {
    if (cron === "* * * * *") return t("everyMinute");
    if (cron === "0 * * * *") return t("everyHour");
    const daily = /^(\d|[0-5]\d) (\d|[01]\d|2[0-3]) \* \* \*$/.exec(cron);
    if (daily) return t("dailyAt", { time: [daily[2], daily[1]].map((part) => part.padStart(2, "0")).join(":") });
    return t("cron", { cron });
  };
  return (
    <Box position="relative">
      <SettingsField
        field={{
          id: row.id,
          type: "boolean",
          label: row.title,
          description: describeSchedule(row.cron),
          value: row.enabled,
          disabled: group.disabled,
          onChange: async (enabled) => {
            clearError();
            try {
              await onToggle({ instanceId: group.id, automationId: row.id, enabled });
              clearError();
            } catch (error) {
              showError({ title: error instanceof Error ? error.message : String(error) });
            }
          },
        }}
      />
      {errorNotice && (
        <Box position="absolute" bottom="md" insetInline="0">
          {errorNotice}
        </Box>
      )}
    </Box>
  );
};

export const AutomationSettingsView = ({ groups, onToggle }: AutomationSettingsViewProps) => {
  const { t } = useTranslation("projects", { keyPrefix: "projectSettings.extensionsPanel.automations" });
  if (!groups.length) return <EmptyState title={t("empty")} description={t("emptyHint")} />;
  return (
    <Stack gap="2xl">
      {groups.map((group) => (
        <SettingsGroup
          key={group.id}
          title={
            <HStack as="span" gap="sm">
              <ExtensionIcon name={group.icon} size="sm" />
              {group.displayName}
            </HStack>
          }
        >
          {group.automations.map((row) => (
            <AutomationField key={row.id} group={group} row={row} onToggle={onToggle} />
          ))}
        </SettingsGroup>
      ))}
    </Stack>
  );
};

export const AutomationSettingsPanel = ({ projectId }: { projectId: string }) => {
  const { t } = useTranslation("projects");
  const metadata = useProjectExtensionMetadata(projectId);
  const inventory = useScopedQuery(getProjectExtensionQueries(projectId).installed);
  const rows = useProjectedAutomationPreferences(projectId, metadata.data?.automations);
  const sourceChanging = usePendingExtensionSourceChanges(projectId);
  const change = useSetExtensionAutomationEnabled(projectId);
  const error = metadata.error ?? inventory.error;
  if (error)
    return (
      <ReadErrorRecovery
        title={t("projectSettings.extensionsPanel.automations.loadFailed")}
        error={error instanceof Error ? error.message : String(error)}
        retryLabel={t("opening.retry")}
        retry={() => {
          metadata.refresh();
          inventory.refresh();
        }}
      />
    );
  if (!metadata.data || !inventory.data) return <SettingsContentSkeleton />;
  const groups = projectAutomationGroups(
    inventory.data.extensions,
    rows,
    createExtensionStringResolver(getRuntimeCollections(), projectId),
    sourceChanging,
  );
  return <AutomationSettingsView groups={groups} onToggle={change.mutateAsync} />;
};
