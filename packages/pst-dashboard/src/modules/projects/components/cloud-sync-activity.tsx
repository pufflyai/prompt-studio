import { Button, HStack, Progress, Stack, Text } from "@chakra-ui/react";
import { AlertMessage, ItemSection } from "@pstdio/ui";
import { useMutation } from "@tanstack/react-query";
import { CircleAlert, CircleCheck, CloudDownload, CloudUpload, RefreshCw, WifiOff } from "lucide-react";
import type { ProjectSyncFile, ProjectSyncSource } from "pstdio-api-contracts";
import { useTranslation } from "react-i18next";
import { getApiClient } from "@/lib/api";
import { ContinueSync } from "./continue-sync";

const CloudFileTransfer = ({ file }: { file: ProjectSyncFile }) => {
  const { t } = useTranslation("projects");
  const Icon = file.direction === "download" ? CloudDownload : CloudUpload;
  const percentage =
    file.totalBytes > 0 ? Math.min(100, Math.floor((file.completedBytes / file.totalBytes) * 100)) : null;
  const active = file.status === "active";
  const name = file.name ?? t("cloudStatus.unnamedFile", { defaultValue: "Unnamed file" });
  const label = {
    queued: t("cloudStatus.queued", { defaultValue: "Queued" }),
    active:
      file.direction === "download"
        ? t("cloudStatus.fileDownloading", { defaultValue: "Downloading" })
        : t("cloudStatus.fileUploading", { defaultValue: "Uploading" }),
    completed: t("cloudStatus.fileComplete", { defaultValue: "Complete" }),
    failed: t("cloudStatus.fileFailed", { defaultValue: "Failed" }),
  }[file.status];
  return (
    <Stack gap="2xs" ps="lg">
      <HStack textStyle="label/XS" color="fg.muted">
        <Icon size={13} aria-hidden />
        <Text flex="1" minW="0" overflowWrap="anywhere">
          {name}
        </Text>
        <Text flexShrink="0">{label}</Text>
      </HStack>
      {active && (
        <Progress.Root size="xs" value={percentage} aria-label={name}>
          <Progress.Track>
            <Progress.Range />
          </Progress.Track>
        </Progress.Root>
      )}
    </Stack>
  );
};

const WaitingSource = ({
  projectId,
  sourceId,
  decision,
  name,
}: {
  projectId: string;
  sourceId: "records" | "private";
  decision: string;
  name: string;
}) => {
  const action = useMutation({
    mutationFn: () => getApiClient().account.continueProjectSync(projectId, sourceId, decision),
  });
  return (
    <ContinueSync
      name={name}
      working={action.isPending || action.isSuccess}
      failed={action.isError}
      onContinue={() => action.mutate()}
    />
  );
};

const CloudSyncSource = ({ projectId, source }: { projectId: string; source: ProjectSyncSource }) => {
  const { t } = useTranslation("projects");
  const retry = useMutation({ mutationFn: () => getApiClient().account.retryProjectSyncSource(projectId, source.id) });
  const name = source.name ?? source.id;
  const waiting = source.continuationId && (source.id === "records" || source.id === "private") ? source.id : undefined;
  const working = source.busy || !source.downloaded;
  const state = source.error || !source.connected || working;
  const presentation = () => {
    if (source.error)
      return { Icon: CircleAlert, label: t("cloudStatus.sourceError", { defaultValue: "Needs attention" }) };
    if (!source.connected) return { Icon: WifiOff, label: t("cloudStatus.offline", { defaultValue: "Offline" }) };
    if (waiting)
      return { Icon: CircleAlert, label: t("cloudStatus.waitingForDevice", { defaultValue: "Waiting for a device" }) };
    if (working) return { Icon: RefreshCw, label: t("cloudStatus.syncing", { defaultValue: "Syncing" }) };
    if (source.pending)
      return { Icon: CloudUpload, label: t("cloudStatus.pending", { defaultValue: "Waiting to sync" }) };
    return { Icon: CircleCheck, label: t("cloudStatus.synced", { defaultValue: "Synced" }) };
  };
  const { Icon, label } = presentation();
  return (
    <Stack gap="xs">
      <HStack minW="0">
        <Icon size={14} aria-hidden />
        <Text textStyle="label/S/regular" flex="1" minW="0" overflowWrap="anywhere">
          {name}
        </Text>
        <Text textStyle="label/XS" color="fg.muted" flexShrink="0">
          {label}
        </Text>
        {state && source.canRetry && !(waiting && source.connected) && (
          <Button
            size="2xs"
            variant="ghost"
            loading={retry.isPending}
            aria-label={t("cloudStatus.retrySource", { defaultValue: "Retry {{name}}", name })}
            onClick={() => retry.mutate()}
          >
            {t("cloudStatus.retry", { defaultValue: "Retry" })}
          </Button>
        )}
      </HStack>
      {waiting && source.connected && source.continuationId && (
        <WaitingSource
          key={source.continuationId}
          projectId={projectId}
          sourceId={waiting}
          decision={source.continuationId}
          name={name}
        />
      )}
      {(retry.error || source.error) && (
        <AlertMessage compact status="error" title={retry.error?.message ?? source.error ?? ""} />
      )}
      {[...source.files].reverse().map((file) => (
        <CloudFileTransfer key={file.id} file={file} />
      ))}
    </Stack>
  );
};

export const CloudSyncActivity = ({ projectId, sources }: { projectId: string; sources: ProjectSyncSource[] }) => {
  const { t } = useTranslation("projects");
  if (!sources.length) return null;
  return (
    <ItemSection
      title={t("cloudStatus.activity", { defaultValue: "Sync activity" })}
      defaultOpen={sources.some((source) => !!source.continuationId)}
    >
      <Stack gap="sm" py="xs">
        {sources.map((source) => (
          <CloudSyncSource key={source.id} projectId={projectId} source={source} />
        ))}
      </Stack>
    </ItemSection>
  );
};
