import type { AccountDevice, AccountSignInProvider } from "@pstdio/sdk/extensions";
import { Input } from "@ui-sdk/react/input";
import { type ReactNode, useState } from "react";
import { AccountSignInActions, AccountSignInNotice } from "./account-sign-in-actions";
import { Button } from "./button";
import { useCloudContext } from "./cloud-context";
import { CloudError } from "./cloud-error";
import { CloudIcon, CloudLabel } from "./cloud-label";
import { CloudScroll } from "./cloud-scroll";
import { ConfirmLocal } from "./confirm-local";
import { useCloud } from "./use-cloud";
import { useProjectSync } from "./use-project-sync";

const SectionTitle = (props: { icon: string; children: ReactNode }) => {
  const { icon, children } = props;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: "var(--pstdio-space-md)" }}>
      <CloudIcon name={icon} />
      <h2>{children}</h2>
    </div>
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
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-md)", position: "relative" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: "var(--pstdio-space-lg)",
          justifyContent: "space-between",
        }}
      >
        <CloudIcon name={device.current ? "laptop" : "monitor"} />
        <div
          style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xs)", flex: "1", minWidth: 0 }}
        >
          {renaming ? (
            <Input
              data-size="sm"
              aria-label={t("devices.name", "Device name")}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
            />
          ) : (
            <p>{device.name}</p>
          )}
          <p className="cloud-label-muted">{presence}</p>
        </div>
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
      </div>
      {error && <CloudError message={error} onClose={() => setError(undefined)} />}
    </div>
  );
};

const ProjectSync = (props: {
  projectId: string;
  data: NonNullable<ReturnType<typeof useCloud>["data"]>;
  online: boolean;
  refresh: ReturnType<typeof useCloud>["refresh"];
  busy: boolean;
}) => {
  const { projectId, data, online, refresh, busy } = props;
  const { t } = useCloudContext();
  const [confirming, setConfirming] = useState(false);
  const { local, shown, syncing, error, clearError, sync, makeLocal } = useProjectSync(projectId, data, refresh);
  return (
    <>
      <section className="cloud-card">
        <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)", position: "relative" }}>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: "var(--pstdio-space-md, 0.5rem)",
              justifyContent: "space-between",
            }}
          >
            <SectionTitle icon="folder">{t("project.title", "This project")}</SectionTitle>
            <CloudLabel data={shown} online={online} />
          </div>
          {local && (
            <>
              <p className="cloud-copy-muted">
                {t(
                  "project.merge",
                  "Syncing again merges the copies. Where both copies changed the same thing, one change is kept.",
                )}
              </p>
              <Button
                size="sm"
                variant="primary"
                style={{ alignSelf: "flex-start" }}
                loading={syncing}
                disabled={busy || syncing}
                onClick={() => void sync()}
              >
                <CloudIcon name="cloud-upload" />
                {t("project.sync", "Sync with Cloud")}
              </Button>
            </>
          )}
        </div>
      </section>
      {!local && (
        <div className="cloud-warning">
          <div>
            <h2>{t("project.makeLocal", "Make this project local")}</h2>
            <p>{t("project.localEffect", "Syncing stops on all devices. Each device keeps its copy.")}</p>
          </div>
          <Button size="2xs" variant="ghost" disabled={busy || syncing} onClick={() => setConfirming(true)}>
            <CloudIcon name="cloud-off" />
            {t("project.makeLocalButton", "Make local")}
          </Button>
        </div>
      )}
      {error && <CloudError inline message={error} onClose={clearError} />}
      <ConfirmLocal
        open={confirming}
        onClose={() => setConfirming(false)}
        headline={t("project.confirmLocal", "Make this project local?")}
        buttonText={t("project.makeLocalButton", "Make local")}
        notificationText={t(
          "project.confirmEffect",
          "Syncing stops on all devices. Each device keeps its copy. Syncing again merges the copies; where both copies changed the same thing, one change is kept.",
        )}
        onConfirm={makeLocal}
      />
    </>
  );
};

export const CloudSettings = (props: { projectId?: string }) => {
  const { projectId } = props;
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
  const signIn = async (provider: AccountSignInProvider) => {
    const login = await client.account.login(undefined, provider);
    try {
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
  const earlyAccess = account?.features?.relay;
  const signingOut = account?.login && !account.signInRequired;
  let accessLabel = t("access.comingSoon", "Coming soon");
  if (earlyAccess) accessLabel = t("access.enabled", "Early access enabled");
  if (account?.features === null) accessLabel = t("access.loading", "Checking Cloud access…");
  return (
    <div className="cloud-settings">
      <CloudScroll>
        <div className="cloud-settings-body">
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
          <section className="cloud-card">
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: "var(--pstdio-space-lg)",
                position: "relative",
              }}
            >
              <SectionTitle icon="user-round">{t("account.title", "Account")}</SectionTitle>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "var(--pstdio-space-md, 0.5rem)",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                }}
              >
                <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xs)" }}>
                  <p>
                    {account?.signInRequired
                      ? t("status.signInAgain", "Sign in again")
                      : (account?.login?.email ??
                        (account?.login ? t("status.signedIn", "Signed in") : t("account.signedOut", "Not signed in")))}
                  </p>
                  {data?.signingIn && <CloudLabel data={data} online={online} />}
                </div>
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
                    pending={!!data?.signingIn}
                    disabled={!data}
                    busy={!!busy}
                    signIn={(provider) => void run("account", () => signIn(provider))}
                    cancel={() => void run("account", cancelSignIn)}
                  />
                )}
              </div>
              <AccountSignInNotice
                actionError={actionError?.section === "account" ? actionError.message : undefined}
                attempt={busy || signingOut ? undefined : account?.loginAttempt}
              />
            </div>
          </section>
          {account?.login && (
            <section className="cloud-card">
              <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)" }}>
                <SectionTitle icon="shield-check">{t("access.title", "Cloud access")}</SectionTitle>
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: "var(--pstdio-space-md)",
                    color: "var(--ui-muted-foreground)",
                  }}
                >
                  <CloudIcon name={earlyAccess ? "circle-check" : "cloud"} />
                  <p>{accessLabel}</p>
                </div>
              </div>
            </section>
          )}
          {account?.login && data && (
            <>
              <section className="cloud-card">
                <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xl)" }}>
                  <SectionTitle icon="monitor">{t("devices.yours", "Your devices")}</SectionTitle>
                  {data.devices.map((device) => (
                    <DeviceRow key={device.id} device={device} onChange={refresh} />
                  ))}
                </div>
              </section>
              {earlyAccess && projectId && (
                <ProjectSync projectId={projectId} data={data} online={online} refresh={refresh} busy={!!busy} />
              )}
            </>
          )}
        </div>
      </CloudScroll>
    </div>
  );
};
