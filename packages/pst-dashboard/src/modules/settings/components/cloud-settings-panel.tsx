import { Button, HStack, Input, Stack, Text } from "@chakra-ui/react";
import type { AccountStatus } from "@pstdio/sdk/client";
import type { AccountSignInProvider } from "@pstdio/sdk/extensions";
import { useScopedQuery } from "@pstdio/sdk/extensions/react";
import {
  AlertMessage,
  ItemSection,
  ReadErrorRecovery,
  SettingsContentSkeleton,
  SettingsGroup,
  SettingsRow,
} from "@pstdio/ui";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getRuntimeApiClient } from "@/lib/api";
import { getDashboardAccountStatusQuery } from "@/lib/scoped-queries";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { useBilling } from "@/shared/cloud/use-billing";
import { useCloudSignIn } from "@/shared/cloud/use-cloud-sign-in";
import { useTeamsEnabled } from "@/shared/settings/synced-settings";
import { CloudDevices } from "./cloud-devices";
import { CloudPlan } from "./cloud-plan";
import { CloudProjectControls } from "./cloud-project-controls";

const CloudManagerSettings = ({
  selection,
  disabled,
  save,
}: {
  selection: { deploymentOrigin: string | null; managerOrigin: string; activeManagerOrigin: string | null };
  disabled: boolean;
  save(origin: string | null, confirmed: boolean, onSuccess: () => void): void;
}) => {
  const { t } = useTranslation("settings");
  const [draft, setDraft] = useState<string>();
  const [confirmation, setConfirmation] = useState<{ current: string; target: string | null }>();
  const current = selection.activeManagerOrigin;
  const origin = draft ?? selection.deploymentOrigin ?? new URL(selection.managerOrigin).origin;
  const targetManager = `${origin.trim().replace(/\/+$/, "")}/accounts`;
  const unchanged = targetManager === selection.managerOrigin && (!current || current === targetManager);
  const submit = (target: string | null, confirmed = false) => {
    if (current && !confirmed) return setConfirmation({ current, target });
    save(target, confirmed, () => {
      setConfirmation(undefined);
      setDraft(undefined);
    });
  };
  return (
    <ItemSection title={t("cloud.advanced", { defaultValue: "Advanced" })} defaultOpen={false}>
      <Stack gap="sm" py="sm">
        <SettingsGroup>
          <SettingsRow
            wide
            label={t("cloud.deploymentUrl", { defaultValue: "Deployment URL" })}
            description={t("cloud.deploymentDescription", {
              defaultValue: "Enter the HTTPS origin of your Cloud deployment.",
            })}
          >
            {(control) => (
              <Input
                {...control}
                value={origin}
                onChange={(event) => {
                  setConfirmation(undefined);
                  setDraft(event.currentTarget.value);
                }}
              />
            )}
          </SettingsRow>
        </SettingsGroup>
        <HStack>
          <Button
            variant="outline"
            disabled={disabled || !origin.trim() || unchanged}
            onClick={() => submit(origin.trim())}
          >
            {t("cloud.save", { defaultValue: "Save" })}
          </Button>
          <Button variant="ghost" disabled={disabled || !selection.deploymentOrigin} onClick={() => submit(null)}>
            {t("cloud.resetUrl", { defaultValue: "Use default URL" })}
          </Button>
        </HStack>
        {confirmation && confirmation.current === current && (
          <Button disabled={disabled} onClick={() => submit(confirmation.target, true)}>
            {t("cloud.switch", { defaultValue: "Sign out and switch deployment" })}
          </Button>
        )}
      </Stack>
    </ItemSection>
  );
};

const CloudConnectedSettings = ({ account, projectId }: { account?: AccountStatus; projectId?: string }) => {
  const { t } = useTranslation("settings");
  const teamsEnabled = useTeamsEnabled();
  const login = account?.login;
  const { data: plan } = useBilling(login ?? undefined, { enabled: teamsEnabled && !account?.signInRequired });
  if (!account || !login || account.signInRequired) return null;
  const teamId = projectId && (account.teamProjectOwners?.[projectId] ?? account.teamProjects?.[projectId]);
  const isMember = account.teamAccounts?.some((team) => team.accountId === teamId && team.role === "member");
  // With Teams on, the Cloud item in the status bar changes where a project syncs. Only a team's owner can use it.
  const showProject = !teamsEnabled || isMember;
  const sessionKey = JSON.stringify([login.managerOrigin, login.accountId, login.deviceId]);
  return (
    <>
      {account.features?.relay === false && !plan && (
        <Text textStyle="paragraph/S/regular" color="fg.muted">
          {t("cloud.noAccess", { defaultValue: "Cloud sync is coming soon for this account." })}
        </Text>
      )}
      {teamsEnabled && <CloudPlan key={`plan:${sessionKey}`} login={login} account={account} />}
      {projectId && showProject && (
        <CloudProjectControls key={`${sessionKey}:${projectId}`} projectId={projectId} account={account} />
      )}
      <CloudDevices key={sessionKey} login={login} />
    </>
  );
};

function SignInOptions({
  providers = ["google", "microsoft"],
  busy,
  onSelect,
  retry,
}: {
  providers?: AccountSignInProvider[];
  busy: boolean;
  onSelect(provider: AccountSignInProvider): void;
  retry(): void;
}) {
  const { t } = useTranslation("settings");
  const providerLabels = {
    google: t("cloud.signInGoogle", { defaultValue: "Sign in with Google" }),
    microsoft: t("cloud.signInMicrosoft", { defaultValue: "Sign in with Microsoft" }),
    github: t("cloud.signInGitHub", { defaultValue: "Sign in with GitHub" }),
  };
  return (
    <>
      {providers.map((provider) => (
        <Button
          key={provider}
          data-cloud-provider={provider}
          variant="outline"
          disabled={busy}
          onClick={() => onSelect(provider)}
        >
          {providerLabels[provider]}
        </Button>
      ))}
      {providers.length === 0 && (
        <ReadErrorRecovery
          title={t("cloud.discoveryFailed", {
            defaultValue: "Could not load sign-in options. Check the deployment URL or retry.",
          })}
          retry={retry}
          retryLabel={t("runtimeSettings.retry")}
        />
      )}
    </>
  );
}

export const CloudSettingsPanel = ({ projectId }: { projectId?: string }) => {
  const { t } = useTranslation("settings");
  const runtime = getRuntimeCollections();
  const statusQuery = getDashboardAccountStatusQuery(runtime);
  const status = useScopedQuery(statusQuery);
  const account = status.data;
  const actions = getRuntimeApiClient(runtime).account;
  const [actionError, setActionError] = useState<Error | null>(null);
  const feedback = { onMutate: () => setActionError(null), onError: (error: Error) => setActionError(error) };
  const { deployment, preferences, signIn, cancel } = useCloudSignIn(feedback);
  const update = useMutation({
    ...feedback,
    mutationFn: actions.selectDeployment,
    onSuccess: () => deployment.invalidate(),
  });
  const signOut = useMutation({ ...feedback, mutationFn: actions.logout });
  const saved = preferences.data;
  if (!account || !saved) {
    const missing = !account ? status : preferences;
    return missing.error ? (
      <ReadErrorRecovery
        title={missing.error.message}
        retry={() => (!account ? statusQuery : deployment).invalidate()}
        retryLabel={t("runtimeSettings.retry")}
      />
    ) : (
      <SettingsContentSkeleton />
    );
  }
  const busy = update.isPending || signIn.isPending || cancel.isPending || signOut.isPending;
  const attempt = account?.loginAttempt;
  const pending = attempt?.status === "pending";
  const login = account?.login;
  const showProviders = !login || account?.signInRequired;
  const message =
    actionError?.message ??
    (account?.loginAttempt?.status === "failed"
      ? t("cloud.signInFailed", { defaultValue: "Sign-in did not complete. Try again." })
      : undefined);
  return (
    <Stack gap="md">
      <Stack gap="sm" align="start">
        {login && (
          <Text textStyle="paragraph/S/regular" color="fg.muted">
            {t("cloud.connected", {
              defaultValue: "Connected to {{account}}",
              account: login.email ?? login.managerOrigin,
            })}
          </Text>
        )}
        {pending && (
          <Button disabled={busy} onClick={() => cancel.mutate(attempt.id)}>
            {t("cloud.cancelSignIn", { defaultValue: "Cancel sign-in" })}
          </Button>
        )}
        {!pending && (
          <HStack flexWrap="wrap">
            {showProviders && (
              <SignInOptions
                providers={saved.signInProviders}
                busy={busy}
                onSelect={signIn.mutate}
                retry={() => deployment.invalidate()}
              />
            )}
            {login && (
              <Button variant="ghost" disabled={busy} onClick={() => signOut.mutate()}>
                {t("cloud.signOut", { defaultValue: "Sign out" })}
              </Button>
            )}
          </HStack>
        )}
      </Stack>
      {!pending && <CloudConnectedSettings account={account} projectId={projectId} />}
      <CloudManagerSettings
        key={JSON.stringify([saved.deploymentOrigin, saved.activeManagerOrigin, login?.accountId])}
        selection={saved}
        disabled={busy || pending}
        save={(deploymentOrigin, confirmed, onSuccess) => update.mutate({ deploymentOrigin, confirmed }, { onSuccess })}
      />
      {message && <AlertMessage compact status="error" title={message} />}
    </Stack>
  );
};
