import { Stack } from "@chakra-ui/react";
import { useScopedQuery } from "@pstdio/sdk/extensions/react";
import { EmptyState, ReadErrorRecovery, SettingsContentSkeleton, SettingsField, SettingsGroup } from "@pstdio/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getProjectExtensionQueries } from "@/shared/extensions/project-extension-queries";
import { type EnvironmentSource, environmentAccessOptions } from "../data/environment-access-options";
import { ExtensionEnvironmentAccessSection } from "./extension-environment-access-section";

export const EnvironmentAccessView = ({
  projectId,
  extensions,
}: {
  projectId: string;
  extensions: EnvironmentSource[];
}) => {
  const { t } = useTranslation("projects");
  const sorted = environmentAccessOptions(extensions);
  const [selected, setSelected] = useState(sorted[0]?.extensionId);
  const current = sorted.find((entry) => entry.extensionId === selected) ?? sorted[0];
  if (!current) return <EmptyState title={t("projectSettings.extensionsPanel.empty")} />;
  return (
    <Stack gap="lg">
      <SettingsGroup>
        <SettingsField
          field={{
            id: "extension",
            label: t("projectSettings.extensionsPanel.columns.extension"),
            description: current.extensionId,
            type: "selection",
            value: current.extensionId,
            searchable: true,
            options: sorted.map(({ extensionId, displayName, icon }) => ({
              id: extensionId,
              name: displayName,
              description: extensionId,
              icon: icon ?? undefined,
            })),
            onChange: setSelected,
          }}
        />
      </SettingsGroup>
      <ExtensionEnvironmentAccessSection key={current.id} projectId={projectId} extensionId={current.extensionId} />
    </Stack>
  );
};

export const EnvironmentAccessPanel = ({ projectId }: { projectId: string }) => {
  const inventory = useScopedQuery(getProjectExtensionQueries(projectId).installed);
  const { t } = useTranslation("projects");
  if (inventory.error)
    return (
      <ReadErrorRecovery
        title={t("projectSettings.extensionsPanel.loadError")}
        error={inventory.error instanceof Error ? inventory.error.message : String(inventory.error)}
        retryLabel={t("opening.retry")}
        retry={() => inventory.refresh()}
      />
    );
  if (!inventory.data) return <SettingsContentSkeleton />;
  return <EnvironmentAccessView projectId={projectId} extensions={inventory.data.extensions} />;
};
