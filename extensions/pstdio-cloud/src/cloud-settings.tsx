import { HStack, Input, Stack, Text } from "@chakra-ui/react";
import type { AccountDevice, AccountSignInProvider } from "@pstdio/sdk/extensions";
import { AlertMessage, DeleteConfirmationModal, ScrollArea, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { type ReactNode, useState } from "react";
import { AccountSignInActions, AccountSignInNotice, type CloudProvider } from "./account-sign-in-actions";
import { Button } from "./button";
import { useCloudContext } from "./cloud-context";
import { CloudDeploymentSettings } from "./cloud-deployment-settings";
import { CloudError } from "./cloud-error";
import { CloudIcon, CloudLabel } from "./cloud-label";
import { TeamAccounts } from "./team-accounts";
import { TeamProjectAccessAction } from "./team-project-sharing";
import { useCloud } from "./use-cloud";
import { useProjectSync } from "./use-project-sync";

const SectionTitle = (props: { icon: string; children: ReactNode }) => {
  const { icon, children } = props;
  return (
    <HStack gap="xs">
      <CloudIcon name={icon} />
      <Text textStyle="label/M/medium">{children}</Text>
    </HStack>
  );
};

interface ActionError {
  section: string;
  message: string;
}

const DeviceRow = (props: { device: AccountDevice; onChange: () => void }) => {
  const { device, onChange } = props;
  const { client, t } = useCloudContext();
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState(device.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  let presence = t("devices.offline", "Offline");
  if (device.online) presence = t("devices.online", "Online");
  if (device.current) presence = t("devices.current", "This device");
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError(undefined);
    try {
      await action();
      onChange();
    } catch (cause) {
      setError(String(cause));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Stack gap="xs" position="relative">
      <HStack gap="sm" justify="space-between">
        <CloudIcon name={device.current ? "laptop" : "monitor"} />
        <Stack gap="2xs" flex="1" minW="0">
          {renaming ? (
            <Input
              size="sm"
              aria-label={t("devices.name", "Device name")}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
          ) : (
            <Text>{device.name}</Text>
          )}
          <Text textStyle="label/S/regular" color="fg.muted">
            {presence}
          </Text>
        </Stack>
        <Button
          size="sm"
          variant="ghost"
          disabled={busy || (renaming && !draft.trim())}
          onClick={() => {
            if (!renaming) {
              setDraft(device.name);
              setRenaming(true);
              return;
            }
            void run(async () => {
              await client.account.renameDevice(device.id, draft.trim());
              setRenaming(false);
            });
          }}
        >
          <CloudIcon name={renaming ? "check" : "pencil"} />
          {renaming ? t("devices.save", "Save") : t("devices.rename", "Rename")}
        </Button>
        <Button
          size="sm"
          variant="destructive-ghost"
          loading={busy}
          disabled={busy}
          onClick={() => void run(() => client.account.removeDevice(device.id))}
        >
          <CloudIcon name="trash-2" />
          {t("devices.remove", "Remove")}
        </Button>
      </HStack>
      {error && <CloudError message={error} onClose={() => setError(undefined)} />}
    </Stack>
  );
};

const CloudProjectSettings = (props: {
  projectId: string;
  data: NonNullable<ReturnType<typeof useCloud>["data"]>;
  online: boolean;
  refresh: ReturnType<typeof useCloud>["refresh"];
  busy: boolean;
  teamsEnabled: boolean;
}) => {
  const { projectId, data, online, refresh, busy, teamsEnabled } = props;
  const { client, t } = useCloudContext();
  const [confirmation, setConfirmation] = useState<{ name: string; owner: string; scope: string }>();
  const [loadingName, setLoadingName] = useState(false);
  const [nameError, setNameError] = useState<string>();
  const { local, shown, syncing, error, clearError, sync, makeLocal } = useProjectSync(projectId, data, refresh);
  const { account, canManageProject, canReadTeamProjectAccess, owningTeamId, owningTeamName } = data;
  const projectOwner = owningTeamId
    ? (owningTeamName ?? t("teams.teamProject", "Team project"))
    : t("teams.personal", "Personal");
  const scope = JSON.stringify([projectId, account.login?.managerOrigin, account.login?.accountId, owningTeamId]);
  const openConfirmation = async () => {
    setLoadingName(true);
    setNameError(undefined);
    try {
      const name = await client.commands["project-name"]();
      setConfirmation({ name, owner: projectOwner, scope });
    } catch (cause) {
      setNameError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setLoadingName(false);
    }
  };
  return (
    <>
      <SimpleCard>
        <SimpleCardBody>
          <Stack gap="sm" position="relative">
            <HStack justify="space-between">
              <SectionTitle icon="folder">{t("project.title", "This project")}</SectionTitle>
              <CloudLabel data={shown} online={online} />
            </HStack>
            <Text color="fg.muted">{t("teams.projectOwner", "Owning account {{name}}", { name: projectOwner })}</Text>
            <Text textStyle="paragraph/S/regular" color="fg.muted">
              {t(
                "project.scope",
                "Cloud syncs the project's .pstdio folder: notes, boards and other extension data. Other files in the project folder, such as source code, stay on each device.",
              )}
            </Text>
            {local && canManageProject && (
              <>
                <Text textStyle="paragraph/S/regular" color="fg.muted">
                  {t(
                    "project.merge",
                    "Syncing again merges the copies. Where both copies changed the same thing, one change is kept.",
                  )}
                </Text>
                <Button
                  size="sm"
                  variant="primary"
                  alignSelf="flex-start"
                  loading={syncing}
                  disabled={busy || syncing}
                  onClick={() => void sync()}
                >
                  <CloudIcon name="cloud-upload" />
                  {t("project.sync", "Sync with Cloud")}
                </Button>
              </>
            )}
            {teamsEnabled && canReadTeamProjectAccess && owningTeamId && account.login && (
              <TeamProjectAccessAction
                key={JSON.stringify([projectId, owningTeamId, account.login.accountId])}
                accountId={owningTeamId}
                projectId={projectId}
                login={account.login}
                refresh={refresh}
              />
            )}
          </Stack>
        </SimpleCardBody>
      </SimpleCard>
      {!local && canManageProject && (
        <AlertMessage
          status="warning"
          title={t("project.makeLocal", "Make this project local")}
          endElement={
            <Button
              size="2xs"
              variant="ghost"
              disabled={busy || syncing || loadingName}
              onClick={() => void openConfirmation()}
            >
              <CloudIcon name="cloud-off" />
              {t("project.makeLocalButton", "Make local")}
            </Button>
          }
        >
          {t("project.localEffect", "Syncing stops on all devices. Each device keeps its copy.")}
        </AlertMessage>
      )}
      {error && <CloudError inline message={error} onClose={clearError} />}
      {nameError && <CloudError inline message={nameError} onClose={() => setNameError(undefined)} />}
      {!local && canManageProject && confirmation?.scope === scope && (
        <DeleteConfirmationModal
          open
          onClose={() => setConfirmation(undefined)}
          headline={t("project.confirmNamedLocal", "Make {{name}} local?", { name: confirmation.name })}
          buttonText={t("project.makeLocalButton", "Make local")}
          notificationText={t(
            "project.confirmEffect",
            "Syncing stops on all devices. Each device keeps its copy. Syncing again merges the copies; where both copies changed the same thing, one change is kept.",
          )}
          onDelete={() => {
            setConfirmation(undefined);
            makeLocal();
          }}
        >
          <Text>{t("teams.projectOwner", "Owning account {{name}}", { name: confirmation.owner })}</Text>
        </DeleteConfirmationModal>
      )}
    </>
  );
};

export const CloudSettings = (props: { projectId?: string; teamsEnabled: boolean }) => {
  const { projectId, teamsEnabled } = props;
  const { client, t } = useCloudContext();
  const { data, online, error, refresh } = useCloud(projectId, true);
  const [busy, setBusy] = useState<string>();
  const [actionError, setActionError] = useState<ActionError>();
  const run = async (section: string, action: () => Promise<unknown>) => {
    setBusy(section);
    setActionError(undefined);
    try {
      await action();
      refresh();
    } catch (cause) {
      setActionError({ section, message: cause instanceof Error ? cause.message : String(cause) });
    } finally {
      setBusy(undefined);
    }
  };
  const [providers, setProviders] = useState<CloudProvider[] | undefined>(
    typeof client.account.deployment === "function" ? undefined : ["google", "microsoft"],
  );
  const signIn = async (provider: CloudProvider) => {
    // The pinned SDK predates GitHub. Offer it only after the host advertises support.
    if (provider === "github" && !providers?.includes(provider)) return;
    const login = await client.account.login(undefined, provider as AccountSignInProvider);
    try {
      if ((new URL(login.url).searchParams.get("provider") ?? "google") !== provider)
        throw new Error(t("account.updateHost", "Update Prompt Studio to use this sign-in provider."));
      await client.navigation.open({ kind: "href", href: login.url });
    } catch (cause) {
      await client.account.cancelLogin(login.id).catch(() => {});
      throw cause;
    }
  };
  const cancelSignIn = async () => {
    const id = data?.account.loginAttempt?.id;
    if (id) await client.account.cancelLogin(id);
  };
  const account = data?.account;
  const signingOut = account?.login && !account.signInRequired;
  return (
    <Stack h="full" minH="0" gap="0">
      <ScrollArea flex="1" minH="0">
        <Stack gap="md" px="lg" pb="lg" maxW="3xl" w="full" mx="auto" position="relative">
          {error && (
            <CloudError
              message={error}
              action={
                <Button size="sm" onClick={refresh}>
                  {t("actions.retry", "Retry")}
                </Button>
              }
            />
          )}
          <CloudDeploymentSettings onProviders={setProviders} onChange={refresh} disabled={Boolean(busy)} />
          <SimpleCard>
            <SimpleCardBody>
              <Stack gap="sm" position="relative">
                <SectionTitle icon="user-round">{t("account.title", "Account")}</SectionTitle>
                <HStack justify="space-between" flexWrap="wrap">
                  <Stack gap="2xs">
                    <Text>
                      {account?.signInRequired
                        ? t("status.signInAgain", "Sign in again")
                        : (account?.login?.email ??
                          (account?.login
                            ? t("status.signedIn", "Signed in")
                            : t("account.signedOut", "Not signed in")))}
                    </Text>
                    {data?.signingIn && <CloudLabel data={data} online={online} />}
                  </Stack>
                  {signingOut && !data?.signingIn ? (
                    <Button
                      size="sm"
                      variant="outline"
                      loading={busy === "account"}
                      disabled={!!busy}
                      onClick={() => void run("account", () => client.account.logout())}
                    >
                      <CloudIcon name="log-out" />
                      {t("account.signOut", "Sign out")}
                    </Button>
                  ) : (
                    <AccountSignInActions
                      providers={providers}
                      pending={!!data?.signingIn}
                      disabled={!data || (!providers && !data.signingIn)}
                      busy={!!busy}
                      signIn={(provider) => void run("account", () => signIn(provider))}
                      cancel={() => void run("account", cancelSignIn)}
                    />
                  )}
                </HStack>
                <AccountSignInNotice
                  actionError={actionError?.section === "account" ? actionError.message : undefined}
                  attempt={busy || signingOut ? undefined : account?.loginAttempt}
                />
              </Stack>
            </SimpleCardBody>
          </SimpleCard>
          {account?.login && !account.signInRequired && (
            <TeamAccounts
              key={JSON.stringify([account.login.managerOrigin, account.login.accountId, teamsEnabled])}
              teamsEnabled={teamsEnabled}
              account={account}
            />
          )}
          {signingOut && data && (
            <>
              <SimpleCard>
                <SimpleCardBody>
                  <Stack gap="md">
                    <SectionTitle icon="monitor">{t("devices.yours", "Your devices")}</SectionTitle>
                    {data.devices.map((device) => (
                      <DeviceRow key={device.id} device={device} onChange={refresh} />
                    ))}
                  </Stack>
                </SimpleCardBody>
              </SimpleCard>
              {projectId && (
                <CloudProjectSettings
                  teamsEnabled={teamsEnabled}
                  projectId={projectId}
                  data={data}
                  online={online}
                  refresh={refresh}
                  busy={!!busy}
                />
              )}
            </>
          )}
        </Stack>
      </ScrollArea>
    </Stack>
  );
};
