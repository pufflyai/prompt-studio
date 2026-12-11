import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import type { AccountStatus } from "@pstdio/sdk/client";
import { useScopedQuery } from "@pstdio/sdk/extensions/react";
import { AlertMessage, ItemSection, ReadErrorRecovery, SettingsContentSkeleton } from "@pstdio/ui";
import { ParamEditor } from "@pstdio/ui/param-editor";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getRuntimeApiClient } from "@/lib/api";
import { getDashboardAccountStatusQuery } from "@/lib/scoped-queries";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { CloudDevices } from "./cloud-devices";
import { CloudProjectControls } from "./cloud-project-controls";

const CloudManagerSettings = ({
  managerOrigin,
  disabled,
  save,
}: {
  managerOrigin: string;
  disabled: boolean;
  save(origin: string | null, onSuccess: () => void): void;
}) => {
  const { t } = useTranslation("settings");
  const [draft, setDraft] = useState<string>();
  const origin = draft ?? managerOrigin;
  const clearDraft = () => setDraft(undefined);
  return (
    <ItemSection title={t("cloud.advanced", { defaultValue: "Advanced" })} defaultOpen={false}>
      <Stack gap="sm" py="sm">
        <ParamEditor
          changeDelay={0}
          readOnly={disabled}
          params={[
            {
              id: "managerOrigin",
              type: "text",
              name: t("cloud.managerUrl", { defaultValue: "Account manager URL" }),
              description: t("cloud.managerUrlDescription", { defaultValue: "Used the next time you sign in." }),
              defaultValue: origin,
            },
          ]}
          onChange={(_, value) => {
            if (typeof value === "string") setDraft(value);
          }}
        />
        <HStack>
          <Button
            variant="outline"
            disabled={disabled || !origin.trim() || origin.trim() === managerOrigin}
            onClick={() => save(origin.trim(), clearDraft)}
          >
            {t("cloud.save", { defaultValue: "Save" })}
          </Button>
          <Button variant="ghost" disabled={disabled} onClick={() => save(null, clearDraft)}>
            {t("cloud.resetUrl", { defaultValue: "Use default URL" })}
          </Button>
        </HStack>
      </Stack>
    </ItemSection>
  );
};

const CloudConnectedSettings = ({ account, projectId }: { account?: AccountStatus; projectId?: string }) => {
  const { t } = useTranslation("settings");
  const login = account?.login;
  if (!account || !login || account.cloudPaused || account.signInRequired) return null;
  const sessionKey = JSON.stringify([login.managerOrigin, login.accountId, login.deviceId]);
  return (
    <>
      {account.features?.relay === false && (
        <Text textStyle="paragraph/S/regular" color="fg.muted">
          {t("cloud.noAccess", { defaultValue: "Cloud sync is unavailable for this account." })}
        </Text>
      )}
      {projectId && <CloudProjectControls key={`${sessionKey}:${projectId}`} projectId={projectId} account={account} />}
      <CloudDevices key={sessionKey} login={login} />
    </>
  );
};

export const CloudSettingsPanel = ({ projectId }: { projectId?: string }) => {
  const { t } = useTranslation("settings");
  const runtime = getRuntimeCollections();
  const statusQuery = getDashboardAccountStatusQuery(runtime);
  const { data: account } = useScopedQuery(statusQuery);
  const cache = useQueryClient();
  const actions = getRuntimeApiClient(runtime).account;
  const queryKey = ["cloud-preferences", String(runtime.id)];
  const preferences = useQuery({ queryKey, queryFn: ({ signal }) => actions.cloudPreferences({ signal }) });
  const update = useMutation({
    mutationFn: actions.updateCloudPreferences,
    onSuccess: (next) => {
      cache.setQueryData(queryKey, next);
    },
  });
  const signIn = useMutation({
    mutationFn: (provider: "google" | "microsoft") => actions.login(undefined, provider),
    onSuccess: ({ url }) => {
      window.open(url, "_blank", "noopener,noreferrer");
      void cache.invalidateQueries({ queryKey });
    },
  });
  const cancel = useMutation({ mutationFn: actions.cancelLogin });
  const signOut = useMutation({ mutationFn: actions.logout });
  const saved = preferences.data;
  if (!saved) {
    return preferences.error ? (
      <ReadErrorRecovery
        title={preferences.error.message}
        retry={() => void preferences.refetch()}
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
  const connectedHere = login?.managerOrigin === saved.managerOrigin;
  const paused = Boolean(account?.cloudPaused);
  const showProviders = !paused && !connectedHere && !saved.managerOriginInvalid;
  const message =
    (update.error ?? signIn.error ?? cancel.error ?? signOut.error)?.message ??
    (account?.loginAttempt?.status === "failed"
      ? t("cloud.signInFailed", { defaultValue: "Sign-in did not complete. Try again." })
      : undefined);
  return (
    <Stack gap="md">
      <Stack gap="sm" align="start">
        {login && (
          <HStack
            role="group"
            aria-label={t("cloud.account", { defaultValue: "Cloud account" })}
            w="full"
            flexWrap="wrap"
          >
            <ParamEditor
              params={[
                {
                  id: "email",
                  type: "property",
                  name: t("cloud.signedInAs", { defaultValue: "Signed in as" }),
                  value: login.email ?? t("cloud.emailUnavailable", { defaultValue: "Email unavailable" }),
                },
              ]}
            />
            {!pending && (
              <Button variant="ghost" disabled={busy} onClick={() => signOut.mutate()}>
                {t("cloud.signOut", { defaultValue: "Sign out" })}
              </Button>
            )}
          </HStack>
        )}
        {pending && (
          <Button disabled={busy} onClick={() => cancel.mutate(attempt.id)}>
            {t("cloud.cancelSignIn", { defaultValue: "Cancel sign-in" })}
          </Button>
        )}
        {!pending && (
          <HStack flexWrap="wrap">
            {paused && (
              <Button variant="outline" disabled={busy} onClick={() => update.mutate({ enabled: true })}>
                {t("cloud.resumeSync", { defaultValue: "Resume sync" })}
              </Button>
            )}
            {showProviders && (
              <>
                <Button variant="outline" disabled={busy} onClick={() => signIn.mutate("google")}>
                  {t("cloud.signInGoogle", { defaultValue: "Sign in with Google" })}
                </Button>
                <Button variant="outline" disabled={busy} onClick={() => signIn.mutate("microsoft")}>
                  {t("cloud.signInMicrosoft", { defaultValue: "Sign in with Microsoft" })}
                </Button>
              </>
            )}
          </HStack>
        )}
      </Stack>
      {!pending && <CloudConnectedSettings account={account} projectId={projectId} />}
      <CloudManagerSettings
        managerOrigin={saved.managerOrigin}
        disabled={busy || pending}
        save={(managerOrigin, onSuccess) => update.mutate({ managerOrigin }, { onSuccess })}
      />
      {saved.managerOriginInvalid && (
        <AlertMessage
          compact
          status="error"
          title={t("cloud.managerUrlInvalid", { defaultValue: "Set a valid HTTPS account manager URL in Advanced." })}
        />
      )}
      {message && <AlertMessage compact status="error" title={message} />}
    </Stack>
  );
};
