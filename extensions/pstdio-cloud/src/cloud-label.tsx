import {
  Check,
  CircleCheck,
  Clock,
  Cloud,
  CloudDownload,
  CloudOff,
  CloudUpload,
  Folder,
  Laptop,
  LogOut,
  Monitor,
  Pencil,
  Settings,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  UserRound,
  UserRoundKey,
  WifiOff,
} from "lucide-react";
import { useCloudContext } from "./cloud-context";
import { cloudStatus } from "./status";
import type { useCloud } from "./use-cloud";

const icons = {
  check: Check,
  "circle-check": CircleCheck,
  clock: Clock,
  cloud: Cloud,
  "cloud-download": CloudDownload,
  "cloud-off": CloudOff,
  "cloud-upload": CloudUpload,
  folder: Folder,
  laptop: Laptop,
  "log-out": LogOut,
  monitor: Monitor,
  pencil: Pencil,
  settings: Settings,
  "shield-check": ShieldCheck,
  "trash-2": Trash2,
  "triangle-alert": TriangleAlert,
  "user-round": UserRound,
  "user-round-key": UserRoundKey,
  "wifi-off": WifiOff,
};

export const CloudIcon = (props: { name: string; compact?: boolean; tone?: "muted" | "success" | "warning" }) => {
  const { name, compact, tone } = props;
  const Icon = icons[name as keyof typeof icons] ?? Cloud;
  return <Icon size={compact ? 14 : 16} className="cloud-icon" data-tone={tone} aria-hidden />;
};

const CloudStatusIcon = (props: { status: ReturnType<typeof cloudStatus>; error?: string }) => {
  const { status, error } = props;
  let icon = status.icon;
  if (error) icon = "triangle-alert";
  if (status.key === "offline") icon = "wifi-off";
  return <CloudIcon name={icon} compact />;
};

export const CloudLabel = (props: { data: ReturnType<typeof useCloud>["data"]; online: boolean; error?: string }) => {
  const { data, online, error } = props;
  const { t } = useCloudContext();
  const status = cloudStatus(data?.account, data?.sync, data?.project, online);
  let label = t("status.loading", "Cloud");
  if (status?.key === "offline") label = t("status.offline", "Connection lost");
  else if (error) label = t("status.attention", "Needs attention");
  else if (data?.signingIn) label = t("status.signingIn", "Signing in…");
  else if (status) {
    switch (status.key) {
      case "signIn":
        label = t("status.signIn", "Sign in");
        break;
      case "signInAgain":
        label = t("status.signInAgain", "Sign in again");
        break;
      case "signedIn":
        label = t("status.signedIn", "Signed in");
        break;
      case "local":
        label = t("status.local", "Local");
        break;
      case "offline":
        label = t("status.offline", "Connection lost");
        break;
      case "attention":
        label = t("status.attention", "Needs attention");
        break;
      case "preparing":
        label = t("status.preparing", "Preparing project");
        break;
      case "downloading":
        label =
          status.percent === undefined
            ? t("status.downloading", "Downloading")
            : t("status.downloadingPercent", "Downloading {{percent}}%", { percent: status.percent });
        break;
      case "uploading":
        label = t("status.uploading", "Uploading");
        break;
      case "waiting":
        label = t("status.waiting", "Waiting to sync");
        break;
      case "checking":
      case "syncing":
        label = t("status.syncing", "Syncing…");
        break;
      case "synced":
        label = t("status.synced", "Synced");
        break;
    }
  }
  let tone = status?.success ? "success" : "muted";
  if (error || status?.warning) tone = "warning";
  return (
    <span className="cloud-status-label" data-tone={tone} title={error}>
      <CloudStatusIcon status={status} error={error} />
      {label}
    </span>
  );
};
