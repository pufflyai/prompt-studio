import { Button, HStack, Spinner, Stack, Text } from "@chakra-ui/react";
import type { AccountStatus } from "@pstdio/sdk/client";
import { AlertMessage, ReadErrorRecovery } from "@pstdio/ui";
import { useTranslation } from "react-i18next";
import { GitHubIcon, GoogleIcon, MicrosoftIcon } from "@/shared/cloud/sign-in-provider-icons";
import { useCloudSignIn } from "@/shared/cloud/use-cloud-sign-in";

export const isSignedIn = (account?: AccountStatus) => Boolean(account?.login && !account.signInRequired);

/** Sign-in in the browser. `purpose` says what the person gets from it. */
export const CloudSignIn = ({ account, purpose }: { account: AccountStatus; purpose: string }) => {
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
  const icons = { google: GoogleIcon, microsoft: MicrosoftIcon, github: GitHubIcon };
  const failed = attempt?.status === "failed" && !signIn.isPending;
  return (
    <Stack gap="sm">
      <Text textStyle="paragraph/S/regular" color="fg.muted">
        {purpose}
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
              <Icon />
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
