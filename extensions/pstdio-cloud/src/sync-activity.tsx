import type { ProjectSyncFile, ProjectSyncSource, ProjectSyncStatus } from "@pstdio/sdk/extensions";
import { Progress, ProgressIndicator, ProgressTrack } from "@ui-sdk/react/progress";
import { Tree, TreeGroup, TreeItem, TreeItemIndicator, TreeItemLabel } from "@ui-sdk/react/tree";
import { ChevronDown, LoaderCircle } from "lucide-react";
import type { ReactNode } from "react";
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

export const SyncProgress = (props: { sync: ProjectSyncStatus }) => {
  const { t } = useCloudContext();
  const value = syncProgress(props.sync);
  return (
    <Progress
      className="cloud-sync-progress"
      value={value}
      aria-label={value == null ? t("status.syncing", "Syncing…") : `${value}%`}
    >
      <ProgressTrack>
        <ProgressIndicator />
      </ProgressTrack>
    </Progress>
  );
};

interface SyncTreeNode {
  id: string;
  label: string;
  icon: ReactNode;
  tooltip: string;
  progress?: string;
  children?: SyncTreeNode[];
}

const SyncTreeRow = ({ node }: { node: SyncTreeNode }) => {
  const branch = Boolean(node.children?.length);
  return (
    <TreeItem value={node.id} branch={branch}>
      <TreeItemLabel title={node.tooltip} className="cloud-sync-row">
        {branch ? (
          <TreeItemIndicator>
            <ChevronDown size={12} aria-hidden />
          </TreeItemIndicator>
        ) : null}
        {node.icon}
        <span className="cloud-sync-name">{node.label}</span>
        {node.progress ? <span className="cloud-label-muted">{node.progress}</span> : null}
      </TreeItemLabel>
      {branch ? (
        <TreeGroup>
          {node.children?.map((child) => (
            <SyncTreeRow key={child.id} node={child} />
          ))}
        </TreeGroup>
      ) : null}
    </TreeItem>
  );
};

type Translate = ReturnType<typeof useCloudContext>["t"];

const sourceIcon = (source: ProjectSyncSource) => {
  if (!source.connected) return <CloudIcon name="wifi-off" />;
  if (source.error) return <CloudIcon name="triangle-alert" tone="warning" />;
  if (source.busy || !source.downloaded) return <LoaderCircle className="cloud-spinner" size={16} aria-hidden />;
  return <CloudIcon name="circle-check" tone="success" />;
};

// States show as icons; their words stay in the row's tooltip. Only progress numbers are written out.
const fileNode = (t: Translate, sourceId: string, file: ProjectSyncFile): SyncTreeNode => {
  const name = file.name ?? t("activity.unnamedFile", "File (name unavailable)");
  const direction =
    file.direction === "download"
      ? t("activity.download", "Cloud → This device")
      : t("activity.upload", "This device → Cloud");
  const percentLabel = file.totalBytes ? `${percent(file.completedBytes, file.totalBytes)}%` : "";
  let icon = <CloudIcon name={file.direction === "download" ? "cloud-download" : "cloud-upload"} tone="muted" />;
  let state = percentLabel;
  if (file.status === "queued") {
    icon = <CloudIcon name="clock" tone="muted" />;
    state = t("activity.file.queued", "Queued");
  }
  if (file.status === "completed") {
    icon = <CloudIcon name="circle-check" tone="success" />;
    state = t("activity.file.completed", "Completed");
  }
  if (file.status === "failed") {
    icon = <CloudIcon name="triangle-alert" tone="warning" />;
    state = t("activity.file.failed", "Failed");
  }
  return {
    id: `${sourceId}:${file.id}`,
    label: name,
    icon,
    tooltip: [name, direction, state].filter(Boolean).join(" · "),
    progress: file.status === "active" ? percentLabel : undefined,
  };
};

const sourceNode = (t: Translate, source: ProjectSyncSource): SyncTreeNode => {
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
    icon: sourceIcon(source),
    tooltip: [name, state, source.error].filter(Boolean).join(" · "),
    progress,
    // Newest transfers are reported last.
    children: [...source.files].reverse().map((file) => fileNode(t, source.id, file)),
  };
};

/** Project data owners as file-tree rows; a row with transfers expands to its files, newest first. */
export const SyncActivity = (props: { sync: ProjectSyncStatus }) => {
  const { sync } = props;
  const { t } = useCloudContext();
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
  const label = t("activity.data", "Project data");
  return (
    <section className="cloud-sync-activity">
      <h3 className="cloud-label-muted">{label}</h3>
      <Tree aria-label={label} className="cloud-sync-tree">
        {sources.map((source) => (
          <SyncTreeRow key={source.id} node={sourceNode(t, source)} />
        ))}
      </Tree>
    </section>
  );
};
