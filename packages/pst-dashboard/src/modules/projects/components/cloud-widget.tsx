import { Avatar, Button, HStack, Spinner, Stack, Text } from "@chakra-ui/react";
import type { AccountStatus } from "@pstdio/sdk/client";
import { useScopedQuery } from "@pstdio/sdk/extensions/react";
import { AlertMessage, ReadErrorRecovery } from "@pstdio/ui";
import { Cloud, CloudAlert, CloudOff, KeyRound, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { getDashboardAccountStatusQuery } from "@/lib/scoped-queries";
import { useCollectionSelection } from "@/lib/sync/use-collection-selection";
import { GoogleIcon, MicrosoftIcon } from "@/shared/cloud/sign-in-provider-icons";
import { useCloudSignIn } from "@/shared/cloud/use-cloud-sign-in";
import type { WorkbenchModuleContext } from "@/workbench/public/index";
import { isTeamPlace, useProjectPlace } from "../data/project-place";
import { CloudPopover } from "./cloud-popover";
import { CloudProjectPlace } from "./cloud-project-place";
import {
  CloudProjectSync,
  CloudStatusLabel,
  type CloudStatusPresentation,
  useCloudProjectStatus,
  useCloudStatusPresentation,
} from "./cloud-project-sync";
import { usePlaceName } from "./place-names";

const isSignedIn = (account?: AccountStatus) => Boolean(account?.login && !account.signInRequired);

const useWidgetStatus = (projectId: string): CloudStatusPresentation => {
  const { t } = useTranslation("projects");
  const { account, place, pending, movingTo, unconfirmed, error } = useProjectPlace(projectId);
  const placeName = usePlaceName(account);
  const sync = useCloudProjectStatus(projectId);
  const presentation = useCloudStatusPresentation(sync);
  if (!account) return { label: t("cloudWidget.cloud", { defaultValue: "Cloud" }), icon: Cloud, color: "fg.muted" };
  if (account.loginAttempt?.status === "pending")
    return { label: t("cloudWidget.signingIn", { defaultValue: "Signing in…" }), icon: Cloud, color: "fg.muted" };
  if (!isSignedIn(account))
    return { label: t("cloudWidget.signIn", { defaultValue: "Sign in" }), icon: KeyRound, color: "fg.muted" };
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

const CloudSignIn = ({ account }: { account: AccountStatus }) => {
  const { t } = useTranslation("projects");
  const { deployment, preferences, signIn, cancel } = useCloudSignIn();
  const attempt = account.loginAttempt;
  const error = signIn.error ?? cancel.error;
  if (attempt?.status === "pending")
    return (
      <Stack gap="sm">
        <HStack justify="space-between">
          <HStack gap="sm" role="status">
            <Spinner size="xs" />
            <Text textStyle="label/S/regular">
              {t("cloudWidget.finishSignIn", { defaultValue: "Finish signing in in your browser" })}
            </Text>
          </HStack>
          <Button size="xs" variant="ghost" loading={cancel.isPending} onClick={() => cancel.mutate(attempt.id)}>
            {t("cloudPlace.cancel", { defaultValue: "Cancel" })}
          </Button>
        </HStack>
        {error && <AlertMessage compact status="error" title={error.message} />}
      </Stack>
    );
  const providers = preferences.data?.signInProviders ?? (preferences.data ? ["google", "microsoft"] : undefined);
  const labels = {
    google: t("cloudWidget.google", { defaultValue: "Sign in with Google" }),
    microsoft: t("cloudWidget.microsoft", { defaultValue: "Sign in with Microsoft" }),
    github: t("cloudWidget.github", { defaultValue: "Sign in with GitHub" }),
  };
  const icons = { google: GoogleIcon, microsoft: MicrosoftIcon, github: undefined };
  const failed = attempt?.status === "failed" && !signIn.isPending;
  return (
    <Stack gap="sm">
      <Text textStyle="paragraph/S/regular" color="fg.muted">
        {t("cloudWidget.signInPurpose", {
          defaultValue: "Sync projects on all your devices and share them with a team.",
        })}
      </Text>
      {(["google", "microsoft", "github"] as const)
        .filter((provider) => providers?.includes(provider))
        .map((provider) => {
          const Icon = icons[provider];
          return (
            <Button
              key={provider}
              size="sm"
              variant="outline"
              disabled={signIn.isPending}
              onClick={() => signIn.mutate(provider)}
            >
              {Icon && <Icon />}
              {labels[provider]}
            </Button>
          );
        })}
      {(preferences.error || providers?.length === 0) && (
        <ReadErrorRecovery
          title={t("cloudWidget.discoveryFailed", { defaultValue: "Could not load the sign-in options." })}
          retry={() => deployment.invalidate()}
          retryLabel={t("opening.retry")}
        />
      )}
      {(error || failed) && (
        <AlertMessage
          compact
          status="error"
          title={
            error?.message ?? t("cloudWidget.signInFailed", { defaultValue: "Sign-in did not complete. Try again." })
          }
        />
      )}
    </Stack>
  );
};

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
      {account && !login && <CloudSignIn account={account} />}
      {login && (
        <Stack gap="sm" align="start">
          <CloudProjectPlace login={login} projectId={projectId} projectName={String(project?.name ?? "")} />
          {status.sync && <CloudProjectSync ctx={ctx} projectId={projectId} status={status} />}
        </Stack>
      )}
    </CloudPopover>
  );
};
