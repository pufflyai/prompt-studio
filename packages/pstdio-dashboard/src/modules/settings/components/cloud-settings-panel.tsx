import { Button, Collapsible, Field, HStack, Input, Stack, Text } from "@chakra-ui/react";
import { useScopedQuery } from "@pstdio/sdk/extensions/react";
import { AlertMessage, ReadErrorRecovery, SettingsContentSkeleton, Switch } from "@pstdio/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { getRuntimeApiClient } from "@/lib/api";
import { cloudPreferencesQuery } from "@/lib/cloud-preferences";
import { getDashboardAccountStatusQuery } from "@/lib/scoped-queries";
import { getRuntimeCollections } from "@/lib/sync/collections";

export const CloudSettingsPanel = () => {
  const { t } = useTranslation("settings");
  const runtime = getRuntimeCollections();
  const statusQuery = getDashboardAccountStatusQuery(runtime);
  const { data: account } = useScopedQuery(statusQuery);
  const cache = useQueryClient();
  const options = cloudPreferencesQuery(runtime);
  const { queryKey } = options;
  const preferences = useQuery(options);
  const actions = getRuntimeApiClient(runtime).account;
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
  const [draft, setDraft] = useState<string>();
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
  const enabled = saved.enabled;
  const origin = draft ?? saved.managerOrigin;
  const busy = update.isPending || signIn.isPending || cancel.isPending || signOut.isPending;
  const attempt = account?.loginAttempt;
  const pending = attempt?.status === "pending";
  const login = account?.login;
  const connectedHere = login?.managerOrigin === saved.managerOrigin;
  const message =
    (update.error ?? signIn.error ?? cancel.error ?? signOut.error)?.message ??
    (enabled && account?.loginAttempt?.status === "failed"
      ? t("cloud.signInFailed", { defaultValue: "Sign-in did not complete. Try again." })
      : undefined);
  const enabledLabel = t("cloud.enabled", { defaultValue: "Enable Cloud on this device" });

  return (
    <Stack gap="md">
      <HStack justify="space-between">
        <Text>{enabledLabel}</Text>
        <Switch
          checked={enabled}
          disabled={update.isPending}
          inputProps={{ "aria-label": enabledLabel }}
          onCheckedChange={({ checked }) => update.mutate({ enabled: checked })}
        />
      </HStack>
      {enabled && (
        <Stack gap="sm" align="start">
          {login && (
            <Text textStyle="paragraph/S/regular" color="fg.muted">
              {t("cloud.connected", {
                defaultValue: "Connected to {{account}}",
                account: login.email ?? login.managerOrigin,
              })}
            </Text>
          )}
          {connectedHere && account?.features?.relay === false && (
            <Text textStyle="paragraph/S/regular" color="fg.muted">
              {t("cloud.noAccess", { defaultValue: "Cloud sync is unavailable for this account." })}
            </Text>
          )}
          {pending && (
            <Button disabled={busy} onClick={() => cancel.mutate(attempt.id)}>
              {t("cloud.cancelSignIn", { defaultValue: "Cancel sign-in" })}
            </Button>
          )}
          {!pending && connectedHere && (
            <Button disabled={busy} onClick={() => signOut.mutate()}>
              {t("cloud.signOut", { defaultValue: "Sign out" })}
            </Button>
          )}
          {!pending && !connectedHere && (
            <HStack flexWrap="wrap">
              <Button variant="outline" disabled={busy} onClick={() => signIn.mutate("google")}>
                {t("cloud.signInGoogle", { defaultValue: "Sign in with Google" })}
              </Button>
              <Button variant="outline" disabled={busy} onClick={() => signIn.mutate("microsoft")}>
                {t("cloud.signInMicrosoft", { defaultValue: "Sign in with Microsoft" })}
              </Button>
            </HStack>
          )}
        </Stack>
      )}
      <Collapsible.Root>
        <Collapsible.Trigger asChild>
          <Button variant="ghost" alignSelf="start">
            <ChevronDown size={16} />
            {t("cloud.advanced", { defaultValue: "Advanced" })}
          </Button>
        </Collapsible.Trigger>
        <Collapsible.Content>
          <Stack gap="sm" py="sm">
            <Field.Root>
              <Field.Label>{t("cloud.managerUrl", { defaultValue: "Account manager URL" })}</Field.Label>
              <Input value={origin} onChange={(event) => setDraft(event.currentTarget.value)} />
              <Field.HelperText>
                {t("cloud.managerUrlDescription", { defaultValue: "Used the next time you sign in." })}
              </Field.HelperText>
            </Field.Root>
            <HStack>
              <Button
                variant="outline"
                disabled={busy || pending || !origin.trim() || origin.trim() === saved.managerOrigin}
                onClick={() =>
                  update.mutate({ managerOrigin: origin.trim() }, { onSuccess: () => setDraft(undefined) })
                }
              >
                {t("cloud.save", { defaultValue: "Save" })}
              </Button>
              <Button
                variant="ghost"
                disabled={busy || pending}
                onClick={() => update.mutate({ managerOrigin: null }, { onSuccess: () => setDraft(undefined) })}
              >
                {t("cloud.resetUrl", { defaultValue: "Use default URL" })}
              </Button>
            </HStack>
          </Stack>
        </Collapsible.Content>
      </Collapsible.Root>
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
