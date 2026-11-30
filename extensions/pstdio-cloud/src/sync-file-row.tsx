import { HStack, Progress, Stack, Text } from "@chakra-ui/react";
import type { ProjectSyncFile, ProjectSyncSource } from "@pstdio/sdk/extensions";
import { useCloudContext } from "./cloud-context";
import { CloudIcon } from "./cloud-label";

export type SyncFileWithSource = ProjectSyncFile & { source: ProjectSyncSource };

const byteUnits = ["byte", "kilobyte", "megabyte", "gigabyte"] as const;

const formatSyncBytes = (bytes: number) => {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < byteUnits.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return new Intl.NumberFormat(undefined, {
    style: "unit",
    unit: byteUnits[unit],
    unitDisplay: "short",
    maximumFractionDigits: unit === 0 ? 0 : 1,
  }).format(value);
};

const statusColor = { active: "fg", queued: "fg.muted", completed: "fg.success", failed: "fg.error" } as const;

export const SyncFileRow = (props: { file: SyncFileWithSource }) => {
  const { file } = props;
  const { t } = useCloudContext();
  const percent = file.totalBytes > 0 ? Math.min(100, Math.round((file.completedBytes / file.totalBytes) * 100)) : 0;
  const upload = file.direction === "upload";
  const status =
    file.status === "active"
      ? `${percent}%`
      : t(`activity.file.${file.status}`, file.status[0]!.toUpperCase() + file.status.slice(1));
  const size =
    file.status === "active"
      ? t("activity.size", "{{completed}} of {{total}}", {
          completed: formatSyncBytes(file.completedBytes),
          total: formatSyncBytes(file.totalBytes),
        })
      : formatSyncBytes(file.totalBytes);
  return (
    <Stack gap="3xs" py="2xs" data-sync-file={file.status}>
      <HStack gap="xs" minW="0">
        <Text as="span" color="fg.muted" display="inline-flex" flexShrink={0}>
          <CloudIcon name={upload ? "arrow-up" : "arrow-down"} compact />
        </Text>
        <Text textStyle="label/XS/medium" flex="1" minW="0" truncate title={file.name}>
          {file.name ?? t("activity.unnamedFile", "File (name unavailable)")}
        </Text>
        <Text textStyle="label/XS/medium" color={statusColor[file.status]} flexShrink={0}>
          {status}
        </Text>
      </HStack>
      {file.status === "active" && (
        <Progress.Root value={percent} size="xs" aria-label={file.name}>
          <Progress.Track>
            <Progress.Range />
          </Progress.Track>
        </Progress.Root>
      )}
      <Text textStyle="paragraph/XS/regular" color="fg.muted" truncate>
        {[
          upload ? t("activity.upload", "This device → Cloud") : t("activity.download", "Cloud → This device"),
          file.source.name ?? file.source.id,
          size,
        ].join(" · ")}
      </Text>
    </Stack>
  );
};
