import { type AccountSignInProvider, accountEvents } from "@pstdio/sdk/extensions";
import { useScopedQuery } from "@pstdio/sdk/extensions/react";
import { useMutation } from "@tanstack/react-query";
import { getRuntimeApiClient } from "@/lib/api";
import { getDashboardScopedQueries } from "@/lib/scoped-queries";
import { getRuntimeCollections } from "@/lib/sync/collections";

/** The Cloud service this device uses, and signing in to it in the browser. */
export const useCloudSignIn = (feedback?: { onMutate(): void; onError(error: Error): void }) => {
  // Signing in replaces every query of the earlier account. A remembered one would stay empty.
  "use no memo";
  const runtime = getRuntimeCollections();
  const actions = getRuntimeApiClient(runtime).account;
  const deployment = getDashboardScopedQueries(runtime).query({
    id: "account.deployment",
    dependsOn: [accountEvents.changed.id],
    read: () => actions.deployment(),
  });
  const preferences = useScopedQuery(deployment);
  const signIn = useMutation({
    ...feedback,
    mutationFn: (provider: AccountSignInProvider) => actions.login(undefined, provider),
    onSuccess: ({ url }) => {
      window.open(url, "_blank", "noopener,noreferrer");
      deployment.invalidate();
    },
  });
  const cancel = useMutation({ ...feedback, mutationFn: actions.cancelLogin });
  return { deployment, preferences, signIn, cancel };
};
