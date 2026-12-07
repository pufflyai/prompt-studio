import { Box, Progress as ProgressBar, Spinner, Text } from "@chakra-ui/react";
import type { ProjectSyncFile, ProjectSyncSource, ProjectSyncStatus } from "@pstdio/sdk/extensions";
import { TreeList, type TreeListNode } from "@pstdio/ui";
import { useState } from "react";
import { useCloudContext } from "./cloud-context";
import { CloudIcon } from "./cloud-label";
import { syncPhaseLabel } from "./sync-phase";

const percent = (completed: number, total: number) => Math.min(100, Math.floor((completed / total) * 100));

/** One bar for the whole project: document download first, then pending file bytes, otherwise indeterminate. */
export const syncProgress = (sync: ProjectSyncStatus) => {
  const download = sync.download;
  if (download?.total && download.completed < download.total) return percent(download.completed, download.total);
  const files = (sync.sources ?? [])
    .flatMap((source) => source.files)
    .filter((file) => file.status === "active" || file.status === "queued");
  const total = files.reduce((sum, file) => sum + file.totalBytes, 0);
  if (!total) return null;
  return percent(
    files.reduce((sum, file) => sum + file.completedBytes, 0),
    total,
  );
};

// Ark names the bar by its percentage.
export const SyncProgress = (props: { sync: ProjectSyncStatus }) => {
  return (
    <ProgressBar.Root size="xs" value={syncProgress(props.sync)}>
      <ProgressBar.Track>
        <ProgressBar.Range />
      </ProgressBar.Track>
    </ProgressBar.Root>
  );
};

type Translate = ReturnType<typeof useCloudContext>["t"];

const sourceIcon = (source: ProjectSyncSource) => {
  if (!source.connected) return <CloudIcon name="wifi-off" />;
  if (source.error) return <CloudIcon name="triangle-alert" color="fg.warning" />;
  if (source.busy || !source.downloaded) return <Spinner size="xs" />;
  return <CloudIcon name="circle-check" color="fg.success" />;
};

const Progress = (props: { value: string }) => (
  <Text textStyle="label/S/regular" color="fg.muted">
    {props.value}
  </Text>
);

// States show as icons; their words stay in the row's tooltip. Only progress numbers are written out.
const fileNode = (t: Translate, sourceId: string, file: ProjectSyncFile): TreeListNode => {
  const name = file.name ?? t("activity.unnamedFile", "File (name unavailable)");
  const direction =
    file.direction === "download"
      ? t("activity.download", "Cloud → This device")
      : t("activity.upload", "This device → Cloud");
  const percentLabel = file.totalBytes ? `${percent(file.completedBytes, file.totalBytes)}%` : "";
  let icon = <CloudIcon name={file.direction === "download" ? "cloud-download" : "cloud-upload"} color="fg.muted" />;
  let state = percentLabel;
  if (file.status === "queued") {
    icon = <CloudIcon name="clock" color="fg.muted" />;
    state = t("activity.file.queued", "Queued");
  }
  if (file.status === "completed") {
    icon = <CloudIcon name="circle-check" color="fg.success" />;
    state = t("activity.file.completed", "Completed");
  }
  if (file.status === "failed") {
    icon = <CloudIcon name="triangle-alert" color="fg.warning" />;
    state = t("activity.file.failed", "Failed");
  }
  return {
    id: `${sourceId}:${file.id}`,
    label: name,
    rowVariant: "file",
    icon,
    tooltip: [name, direction, state].filter(Boolean).join(" · "),
    endContent: file.status === "active" && percentLabel ? <Progress value={percentLabel} /> : undefined,
  };
};

const sourceNode = (t: Translate, source: ProjectSyncSource): TreeListNode => {
  const name = source.name ?? source.id;
  const state = source.connected
    ? t(`activity.phase.${source.phase}`, syncPhaseLabel(source.phase))
    : t("activity.offline", "Waiting for connection");
  const download = source.download;
  const progress =
    source.connected && download?.total && download.completed < download.total
      ? `${download.completed}/${download.total}`
      : "";
  return {
    id: source.id,
    label: name,
    rowVariant: "file",
    icon: sourceIcon(source),
    tooltip: [name, state, source.error].filter(Boolean).join(" · "),
    endContent: progress ? <Progress value={progress} /> : undefined,
    // Newest transfers are reported last.
    children: [...source.files].reverse().map((file) => fileNode(t, source.id, file)),
  };
};

/** Project data owners as file-tree rows; a row with transfers expands to its files, newest first. */
export const SyncActivity = (props: { sync: ProjectSyncStatus }) => {
  const { sync } = props;
  const { t } = useCloudContext();
  const [expanded, setExpanded] = useState<string[]>([]);
  const sources = sync.sources;
  // Only pending sync work belongs here; folder setup and other project problems have their own alert.
  const pending =
    sync.state !== "synced" ||
    sources?.some(
      (source) =>
        source.busy ||
        source.error ||
        source.files.some((file) => file.status === "active" || file.status === "queued"),
    );
  if (!sources?.length || !pending) return null;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)" }}>
      <Text textStyle="label/S/medium" color="fg.muted">
        {t("activity.data", "Project data")}
      </Text>
      {/* Full-bleed like the sidebar tree: its own inset and row padding line rows up with the heading. */}
      <Box mx="-md" my="-xs">
        <TreeList
          sections={[{ id: "project-data", collapsible: false, nodes: sources.map((source) => sourceNode(t, source)) }]}
          expandedSectionIds={["project-data"]}
          expandedNodeIds={expanded}
          onToggleNode={(id) =>
            setExpanded(expanded.includes(id) ? expanded.filter((item) => item !== id) : [...expanded, id])
          }
        />
      </Box>
    </div>
  );
};
