import { HStack, Icon, Spinner, Text } from "@chakra-ui/react";
import { resolveIconComponent } from "@pstdio/ui";
import { useCloudContext } from "./cloud-context";
import { cloudStatus } from "./status";
import type { useCloud } from "./use-cloud";

export const CloudIcon = (props: { name: string; compact?: boolean; color?: string }) => {
  const { name, color } = props;
  const boxSize = props.compact ? "3.5" : "4";
  if (name.startsWith("data:image/svg+xml;base64,"))
    return (
      <Icon boxSize={boxSize} colorScheme="light" _dark={{ colorScheme: "dark" }} aria-hidden="true" asChild>
        <img src={name} alt="" />
      </Icon>
    );
  const component = resolveIconComponent(name) ?? resolveIconComponent("package");
  return component ? <Icon as={component} boxSize={boxSize} color={color} aria-hidden="true" /> : null;
};

const CloudStatusIcon = (props: { status?: ReturnType<typeof cloudStatus>; active?: boolean; error?: string }) => {
  const { status, active, error } = props;
  if (active && status?.key !== "offline") return <Spinner size="xs" />;
  let icon = status?.icon ?? "cloud";
  if (error) icon = "triangle-alert";
  if (status?.key === "offline") icon = "wifi-off";
  return <CloudIcon name={icon} compact />;
};

export const CloudLabel = (props: { data: ReturnType<typeof useCloud>["data"]; online: boolean; error?: string }) => {
  const { data, online, error } = props;
  const { t } = useCloudContext();
  const status = cloudStatus(data?.account, data?.sync, data?.project, online, data?.projectRelay);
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
      case "checking":
        label = t("status.checking", "Syncing project data");
        break;
      case "waiting":
        label = t("status.waiting", "Waiting to sync");
        break;
      case "syncing":
        label =
          status.count === undefined
            ? t("status.syncing", "Syncing")
            : t("status.syncingCount", "Syncing {{count}}", { count: status.count });
        break;
      case "synced":
        label = t("status.synced", "Synced");
        break;
    }
  }
  const warning = error || status?.warning;
  let color = "fg.muted";
  if (status?.success) color = "fg.success";
  if (warning) color = "fg.warning";
  return (
    <HStack gap="xs" color={color} title={error}>
      <CloudStatusIcon status={status} active={data?.signingIn || status?.active} error={error} />
      <Text textStyle="label/XS" whiteSpace="nowrap">
        {label}
      </Text>
    </HStack>
  );
};
