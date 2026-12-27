import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import { AlertMessage, ScrollArea } from "@pstdio/ui";
import { useMutation } from "@tanstack/react-query";
import type { ProjectReturnAction, ProjectSyncStatus } from "pst-api-contracts";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getApiClient } from "@/lib/api";

export const CloudReturnActions = ({
  projectId,
  changes,
}: {
  projectId: string;
  changes: NonNullable<ProjectSyncStatus["away" | "replaced"]>;
}) => {
  const { t } = useTranslation("projects");
  const replaced = !("state" in changes);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const action = useMutation({
    mutationFn: (selected: ProjectReturnAction) => getApiClient().account.resolveReturnedChanges(projectId, selected),
  });
  return (
    <Stack gap="sm" role="group" aria-label={t("cloudReturn.title", { defaultValue: "Review offline changes" })}>
      <Text>
        {replaced
          ? t("cloudReturn.replaced", {
              defaultValue: "Cloud kept newer edits instead of {{total}} offline changes from this device.",
              total: changes.total,
            })
          : t("cloudReturn.summary", {
              defaultValue: "Review {{total}} offline changes before syncing.",
              total: changes.total,
            })}
      </Text>
      {changes.records.length > 0 && (
        <ScrollArea h="auto" maxH="8rem">
          <Stack as="ul" gap="xs" ps="md">
            {changes.records.map((record) => (
              <Text as="li" key={JSON.stringify([record.extensionId, record.recordId])}>
                {record.label ?? record.recordId}
              </Text>
            ))}
          </Stack>
        </ScrollArea>
      )}
      {action.error && <AlertMessage compact status="error" title={action.error.message} />}
      {replaced && (
        <Button size="sm" variant="outline" loading={action.isPending} onClick={() => action.mutate("dismiss")}>
          {t("cloudReturn.dismiss", { defaultValue: "Dismiss" })}
        </Button>
      )}
      {!replaced && confirmDiscard && (
        <Stack gap="xs">
          <Text>
            {t("cloudReturn.confirm", {
              defaultValue: "Discard this device’s held changes and keep the Cloud version?",
            })}
          </Text>
          <HStack>
            <Button size="sm" variant="outline" onClick={() => setConfirmDiscard(false)}>
              {t("cloudReturn.cancel", { defaultValue: "Cancel" })}
            </Button>
            <Button size="sm" loading={action.isPending} onClick={() => action.mutate("discard")}>
              {t("cloudReturn.discard", { defaultValue: "Discard offline changes" })}
            </Button>
          </HStack>
        </Stack>
      )}
      {!replaced && !confirmDiscard && (
        <HStack flexWrap="wrap">
          <Button size="sm" loading={action.isPending} onClick={() => action.mutate("apply")}>
            {t("cloudReturn.apply", { defaultValue: "Sync offline changes" })}
          </Button>
          <Button size="sm" variant="outline" disabled={action.isPending} onClick={() => setConfirmDiscard(true)}>
            {t("cloudReturn.reviewDiscard", { defaultValue: "Keep Cloud version" })}
          </Button>
        </HStack>
      )}
    </Stack>
  );
};
