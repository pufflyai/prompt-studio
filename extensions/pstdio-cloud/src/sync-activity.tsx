import { HStack, Stack, Text } from "@chakra-ui/react";
import type { ProjectSyncStatus } from "@pstdio/sdk/extensions";
import { ScrollArea, SegmentedControl } from "@pstdio/ui";
import { useState } from "react";
import { Button } from "./button";
import { useCloudContext } from "./cloud-context";
import { CloudError } from "./cloud-error";
import { SyncFileRow, type SyncFileWithSource } from "./sync-file-row";
import { syncPhaseLabel } from "./sync-phase";

// Unfinished transfers come first so the rows that change stay at the top of the list.
const fileStatusOrder = { active: 0, failed: 1, queued: 2, completed: 3 } as const;

export const SyncActivity = (props: { sync: ProjectSyncStatus; projectId?: string }) => {
  const { sync, projectId } = props;
  const { client, t } = useCloudContext();
  const [tab, setTab] = useState("files");
  const [retrying, setRetrying] = useState<string>();
  const [error, setError] = useState<string>();
  const sources = sync.sources ?? [];
  const files: SyncFileWithSource[] = sources
    .flatMap((source) => source.files.map((file) => ({ ...file, source })))
    .sort((left, right) => fileStatusOrder[left.status] - fileStatusOrder[right.status]);
  const retry = async (sourceId: string) => {
    setRetrying(sourceId);
    setError(undefined);
    try {
      await client.account.retryProjectSyncSource(sourceId, projectId);
    } catch (cause) {
      setError(String(cause));
    } finally {
      setRetrying(undefined);
    }
  };
  if (!sync.sources) return null;
  return (
    <Stack gap="sm" position="relative">
      <SegmentedControl
        alignSelf="flex-start"
        aria-label={t("activity.title", "Sync activity")}
        value={tab}
        onValueChange={setTab}
        options={[
          { value: "files", label: t("activity.files", "Files") },
          { value: "data", label: t("activity.data", "Project data") },
        ]}
      />
      <ScrollArea maxH="sm">
        {tab === "files" ? (
          <Stack gap="2xs">
            {files.length === 0 && (
              <Text textStyle="paragraph/XS/regular" color="fg.muted">
                {t("activity.noFiles", "No files are transferring.")}
              </Text>
            )}
            {files.map((file) => (
              <SyncFileRow key={`${file.source.id}:${file.id}`} file={file} />
            ))}
          </Stack>
        ) : (
          <Stack gap="sm">
            {sources.map((source) => (
              <Stack key={source.id} gap="2xs">
                <HStack justify="space-between" gap="sm">
                  <Text textStyle="label/XS/medium" truncate>
                    {source.name ?? source.id}
                  </Text>
                  <Text textStyle="paragraph/XS/regular" color="fg.muted" title={source.error} flexShrink={0}>
                    {!source.connected
                      ? t("activity.offline", "Waiting for connection")
                      : t(`activity.phase.${source.phase}`, syncPhaseLabel(source.phase))}
                  </Text>
                </HStack>
                {source.download && (
                  <Text textStyle="paragraph/XS/regular" color="fg.muted">
                    {t("activity.documents", "{{completed}} internal sync documents ready · Total {{total}}", {
                      completed: source.download.completed,
                      total: source.download.total ?? t("activity.unknown", "not known yet"),
                    })}
                  </Text>
                )}
                {source.lastProgressAt && (
                  <Text textStyle="paragraph/XS/regular" color="fg.muted">
                    {t("activity.lastProgress", "Last progress: {{time}}", {
                      time: new Date(source.lastProgressAt).toLocaleString(),
                    })}
                  </Text>
                )}
                {source.startedAt && source.completedAt && (
                  <Text textStyle="paragraph/XS/regular" color="fg.muted">
                    {t("activity.elapsed", "Completed in {{seconds}} seconds", {
                      seconds: ((Date.parse(source.completedAt) - Date.parse(source.startedAt)) / 1000).toFixed(1),
                    })}
                  </Text>
                )}
                {source.canRetry && (source.busy || source.error || !source.downloaded) && (
                  <Button
                    size="2xs"
                    variant="outline"
                    alignSelf="flex-start"
                    disabled={!!retrying}
                    onClick={() => void retry(source.id)}
                  >
                    {retrying === source.id
                      ? t("activity.retrying", "Cancelling previous work before retry…")
                      : t("activity.retrySource", "Retry {{source}}", { source: source.name ?? source.id })}
                  </Button>
                )}
              </Stack>
            ))}
          </Stack>
        )}
      </ScrollArea>
      {error && <CloudError message={error} onClose={() => setError(undefined)} />}
    </Stack>
  );
};
