import { HStack, Spinner, Stack, Text } from "@chakra-ui/react";
import type { AccountStatus } from "@pstdio/sdk/client";
import { useScopedQuery } from "@pstdio/sdk/extensions/react";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { getRuntimeApiClient } from "@/lib/api";
import { getDashboardAccountStatusQuery } from "@/lib/scoped-queries";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { useCollectionSelection } from "@/lib/sync/use-collection-selection";
import { dashboardCommandIds } from "@/shared/app/commands";
import type { WorkbenchPanelRenderInput } from "@/workbench/public/react";
import { projectTeamAccountId } from "../data/project-copy-scope";
import { findDashboardProject } from "../data/project-data";
import { CloudSignIn, isSignedIn } from "./cloud-sign-in";

/** Longer than the time between two scheduled refreshes of the account. */
const patienceMs = 75_000;

const Waiting = ({ account, projectId }: { account: AccountStatus; projectId: string }) => {
  const { t } = useTranslation("projects");
  const runtime = getRuntimeCollections();
  const [late, setLate] = useState(false);
  // The app may not know yet that this person joined a team in the browser. Reading the teams lets it find out now.
  useQuery({
    queryKey: ["shared-project-teams", runtime.id, account.login?.accountId, projectId],
    queryFn: ({ signal }) => getRuntimeApiClient(runtime).account.teams({ signal }),
    refetchInterval: 5000,
    gcTime: 0,
    retry: false,
  });
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), patienceMs);
    return () => clearTimeout(timer);
  }, []);
  if (late)
    return (
      <Text role="status">
        {t("sharedProject.unavailable", {
          defaultValue: "{{account}} cannot open this project. Sign in with the account that joined the team.",
          account: account.login?.email ?? t("sharedProject.thisAccount", { defaultValue: "This account" }),
        })}
      </Text>
    );
  return (
    <HStack role="status" gap="sm">
      <Spinner size="sm" />
      <Text>{t("sharedProject.waiting", { defaultValue: "Getting the project from Cloud" })}</Text>
    </HStack>
  );
};

/** Opens a project from an invite link. The person may still have to sign in, and the project may be new here. */
export const SharedProject = ({ input }: { input: WorkbenchPanelRenderInput }) => {
  const { t } = useTranslation("projects");
  const id = input.instance.resource?.id ?? "";
  const { data: account } = useScopedQuery(getDashboardAccountStatusQuery());
  useCollectionSelection({ tables: ["projects"] });
  const local = findDashboardProject(id);
  const signedIn = isSignedIn(account);
  const listed = signedIn && Boolean(projectTeamAccountId(account, id) || account?.cloudProjects.includes(id));
  const ready = Boolean(local) || listed;
  const open = useEffectEvent(() => {
    input.workbench.overlays.closeOverlay(input.instance.instanceId);
    void input.workbench.commands.executeCommand(dashboardCommandIds.selectProject, {
      project: { id, name: local?.name ?? input.instance.title ?? id },
      cloudCopyChoice: !local,
    });
  });
  useEffect(() => {
    if (ready) open();
  }, [ready]);
  return (
    <Stack gap="md" p="md">
      <Text as="h2" textStyle="heading/M">
        {t("sharedProject.title", { defaultValue: "Open the shared project" })}
      </Text>
      {account && !signedIn && (
        <CloudSignIn
          account={account}
          purpose={t("sharedProject.signIn", { defaultValue: "Sign in with the account that joined the team." })}
        />
      )}
      {account && signedIn && !ready && <Waiting key={account.login?.accountId} account={account} projectId={id} />}
    </Stack>
  );
};
