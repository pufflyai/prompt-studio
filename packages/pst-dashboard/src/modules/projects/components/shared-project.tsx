import { Button, HStack, Spinner, Stack, Text } from "@chakra-ui/react";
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
import { WORKBENCH_SETTINGS_OPEN_COMMAND_ID, type WorkbenchPanelRenderInput } from "@/workbench/public/react";
import { findDashboardProject } from "../data/project-data";
import { CloudSignIn, isSignedIn } from "./cloud-sign-in";

/** A new project shows up within seconds. After this time, the person probably used another account in the browser. */
const patienceMs = 20_000;

interface WaitingProps {
  account: AccountStatus;
  projectId: string;
  openSettings: () => void;
}

/** The project still opens when it arrives after the explanation. */
const Waiting = ({ account, projectId, openSettings }: WaitingProps) => {
  const { t } = useTranslation("projects");
  const runtime = getRuntimeCollections();
  const [late, setLate] = useState(false);
  // The app may not know yet that this person joined a team in the browser, or that a team has a new project.
  const search = useQuery({
    queryKey: ["shared-project-teams", runtime.id, account.login?.accountId, projectId],
    queryFn: ({ signal }) => getRuntimeApiClient(runtime).account.teams({ signal, refresh: true }),
    refetchInterval: 5000,
    gcTime: 0,
    retry: false,
    networkMode: "always",
  });
  useEffect(() => {
    const timer = setTimeout(() => setLate(true), patienceMs);
    return () => clearTimeout(timer);
  }, []);
  const unavailable = t("sharedProject.unavailable", {
    defaultValue:
      "{{account}} cannot open this project yet. If you joined with another account, sign in with that one.",
    account: account.login?.email ?? t("sharedProject.thisAccount", { defaultValue: "This account" }),
  });
  const unreachable = t("sharedProject.unreachable", {
    defaultValue: "Prompt Studio cannot reach Cloud. The project opens as soon as it can.",
  });
  if (late)
    return (
      <Stack gap="md" align="start">
        <Text role="status">{search.isSuccess ? unavailable : unreachable}</Text>
        <Button size="sm" variant="outline" onClick={openSettings}>
          {t("cloudStatus.settings", { defaultValue: "Cloud settings" })}
        </Button>
      </Stack>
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
  // Not the team that this device remembers: another account that signs in here may not have the project.
  const listed =
    signedIn && Boolean(Object.hasOwn(account?.teamProjects ?? {}, id) || account?.cloudProjects.includes(id));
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
  const openSettings = () => {
    input.workbench.overlays.closeOverlay(input.instance.instanceId);
    void input.workbench.commands.executeCommand(WORKBENCH_SETTINGS_OPEN_COMMAND_ID, { panelId: "cloud" });
  };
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
      {account && signedIn && !ready && (
        <Waiting key={account.login?.accountId} account={account} projectId={id} openSettings={openSettings} />
      )}
    </Stack>
  );
};
