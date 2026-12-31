import { Avatar, HStack, Stack, Text } from "@chakra-ui/react";
import { useScopedQuery } from "@pstdio/sdk/extensions/react";
import { ReadErrorRecovery } from "@pstdio/ui";
import { Cloud, CloudAlert, CloudOff, KeyRound, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getDashboardAccountStatusQuery } from "@/lib/scoped-queries";
import { useCollectionSelection } from "@/lib/sync/use-collection-selection";
import { useBilling } from "@/shared/cloud/use-billing";
import type { WorkbenchModuleContext } from "@/workbench/public/index";
import { isPlacePaused, isTeamPlace, useProjectPlace } from "../data/project-place";
import { CloudPopover } from "./cloud-popover";
import { CloudProjectPlace } from "./cloud-project-place";
import {
  CloudProjectSync,
  CloudStatusLabel,
  type CloudStatusPresentation,
  useCloudProjectStatus,
  useCloudStatusPresentation,
} from "./cloud-project-sync";
import { CloudSignIn, isSignedIn } from "./cloud-sign-in";
import { usePlaceName } from "./place-names";

const labelStaleMs = 60 * 60 * 1000;

const useWidgetStatus = (projectId: string): CloudStatusPresentation => {
  const { t } = useTranslation("projects");
  const { account, place, pending, movingTo, unconfirmed, error } = useProjectPlace(projectId);
  const placeName = usePlaceName(account);
  const sync = useCloudProjectStatus(projectId);
  const presentation = useCloudStatusPresentation(sync);
  // Opening the item reads this again. Here it only tells a payer that a payment failed.
  const { data: plan } = useBilling(isSignedIn(account) ? (account?.login ?? undefined) : undefined, {
    staleTime: labelStaleMs,
  });
  if (!account) return { label: t("cloudWidget.cloud", { defaultValue: "Cloud" }), icon: Cloud, color: "fg.muted" };
  if (account.loginAttempt?.status === "pending")
    return { label: t("cloudWidget.signingIn", { defaultValue: "Signing in…" }), icon: Cloud, color: "fg.muted" };
  if (!isSignedIn(account))
    return { label: t("cloudWidget.signIn", { defaultValue: "Sign in" }), icon: KeyRound, color: "fg.muted" };
  if (plan?.state === "late")
    return {
      label: t("plan.paymentFailed", { defaultValue: "Payment failed" }),
      icon: CloudAlert,
      color: "fg.warning",
    };
  if (isPlacePaused(account, projectId))
    return { label: t("cloudWidget.paused", { defaultValue: "Paused" }), icon: CloudAlert, color: "fg.warning" };
  if (error)
    return {
      label: t("cloudStatus.attention", { defaultValue: "Sync needs attention" }),
      icon: CloudAlert,
      color: "fg.warning",
    };
  if (unconfirmed)
    return { label: t("cloudStatus.offline", { defaultValue: "Offline" }), icon: CloudOff, color: "fg.muted" };
  if (movingTo || (pending && place !== "device"))
    return { label: t("cloudStatus.syncing", { defaultValue: "Syncing" }), icon: RefreshCw, color: "fg.info" };
  if (place === "device")
    return { label: t("cloudWidget.local", { defaultValue: "Local" }), icon: CloudOff, color: "fg.muted" };
  if (presentation.color !== "fg.success" || !isTeamPlace(place)) return presentation;
  return { ...presentation, label: `${presentation.label} · ${placeName(place)}` };
};

export const CloudWidgetLabel = ({ projectId }: { projectId: string }) => (
  <CloudStatusLabel {...useWidgetStatus(projectId)} />
);

const CloudAccount = ({ name }: { name: string }) => (
  <HStack px="md" py="sm" gap="sm" borderTopWidth="1px" borderColor="border.subtle" flexShrink="0">
    <Avatar.Root size="2xs">
      <Avatar.Fallback name={name} />
    </Avatar.Root>
    <Text textStyle="label/S/regular" flex="1" truncate>
      {name}
    </Text>
  </HStack>
);

/** The popover of the Cloud item in the status bar. Signing in and sharing a project start here. */
export const CloudWidget = ({ ctx, projectId }: { ctx: WorkbenchModuleContext; projectId: string }) => {
  const { t } = useTranslation("projects");
  const query = getDashboardAccountStatusQuery();
  const { data: account, error } = useScopedQuery(query);
  const [project] = useCollectionSelection({ tables: ["projects"], rowIds: [projectId], fields: ["name"] });
  const status = useCloudProjectStatus(projectId);
  const login = isSignedIn(account) ? account?.login : undefined;
  return (
    <CloudPopover
      ctx={ctx}
      title={t("cloudWidget.title", { defaultValue: "Prompt Studio Cloud" })}
      footer={login && <CloudAccount name={login.email ?? new URL(login.managerOrigin).host} />}
    >
      {!account && error && (
        <ReadErrorRecovery
          title={error instanceof Error ? error.message : String(error)}
          retry={() => query.invalidate()}
          retryLabel={t("opening.retry")}
        />
      )}
      {account && !login && (
        <CloudSignIn
          account={account}
          purpose={t("cloudWidget.signInPurpose", {
            defaultValue: "Sync projects on all your devices and share them with a team.",
          })}
        />
      )}
      {login && (
        <Stack gap="sm" align="start">
          {/* A payment or question that is open belongs to this person and project only. */}
          <CloudProjectPlace
            key={JSON.stringify([login.managerOrigin, login.accountId, login.deviceId, projectId])}
            login={login}
            projectId={projectId}
            projectName={String(project?.name ?? "")}
          />
          {status.sync && <CloudProjectSync ctx={ctx} projectId={projectId} status={status} />}
        </Stack>
      )}
    </CloudPopover>
  );
};
