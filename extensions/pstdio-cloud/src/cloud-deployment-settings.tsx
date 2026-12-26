import { HStack, Input, Stack, Text } from "@chakra-ui/react";
import { accountEvents } from "@pstdio/sdk/extensions";
import { AlertMessage, SettingsList } from "@pstdio/ui";
import { useEffect, useState } from "react";
import type { CloudProvider } from "./account-sign-in-actions";
import { Button } from "./button";
import { useCloudContext } from "./cloud-context";
import { CloudError } from "./cloud-error";

const hosted = "https://base.prompt.studio";

function deploymentOrigin(value: string) {
  try {
    const url = new URL(value.trim());
    if (url.protocol === "https:" && !url.username && !url.password && url.href === `${url.origin}/`) return url.origin;
  } catch {
    return undefined;
  }
  return undefined;
}

interface CloudDeploymentSettingsProps {
  onChange(): void;
  onProviders(providers: CloudProvider[]): void;
  disabled?: boolean;
}

export function CloudDeploymentSettings({ onChange, disabled, onProviders }: CloudDeploymentSettingsProps) {
  const { client, t } = useCloudContext();
  const [selection, setSelection] = useState<Awaited<ReturnType<typeof client.account.deployment>>>();
  const [edit, setDraft] = useState<string>();
  const draft = edit ?? (selection ? (selection.deploymentOrigin ?? new URL(selection.managerOrigin).origin) : "");
  const [confirmedSwitch, setConfirmedSwitch] = useState<{ current: string; target: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const supported =
    typeof client.account.deployment === "function" && typeof client.account.selectDeployment === "function";
  const target = deploymentOrigin(draft);
  const targetManager = target && `${target}/accounts`;
  const confirm = Boolean(
    confirmedSwitch &&
      confirmedSwitch.current === selection?.activeManagerOrigin &&
      confirmedSwitch.target === targetManager,
  );
  const canSave = Boolean(
    selection &&
      targetManager &&
      (targetManager !== selection.managerOrigin ||
        (selection.activeManagerOrigin && targetManager !== selection.activeManagerOrigin)),
  );

  useEffect(() => {
    if (!supported) return;
    let revision = 0;
    const refresh = () => {
      const request = ++revision;
      void client.account.deployment().then(
        (current) => {
          if (request !== revision) return;
          setSelection(current);
          if ("signInProviders" in current && Array.isArray(current.signInProviders)) {
            onProviders(
              current.signInProviders.filter(
                (id): id is CloudProvider => id === "google" || id === "microsoft" || id === "github",
              ),
            );
          } else onProviders(["google", "microsoft"]);
        },
        (cause) => {
          if (request === revision) {
            onProviders([]);
            setError(cause instanceof Error ? cause.message : String(cause));
          }
        },
      );
    };
    if (!busy) refresh();
    const stop = client.events.subscribe(accountEvents.changed, () => {
      setConfirmedSwitch(undefined);
      if (!busy) refresh();
    });
    if (!busy) window.addEventListener("focus", refresh);
    return () => {
      revision++;
      window.removeEventListener("focus", refresh);
      stop();
    };
  }, [client, supported, busy, onProviders]);

  const save = async () => {
    if (!target || !selection) return;
    setBusy(true);
    setError(undefined);
    try {
      const before = await client.account.deployment();
      setSelection(before);
      const active = before.activeManagerOrigin;
      if (active && targetManager && active !== targetManager && (!confirm || confirmedSwitch?.current !== active)) {
        setConfirmedSwitch({ current: active, target: targetManager });
        return;
      }
      const current = await client.account.selectDeployment({ deploymentOrigin: target, confirmed: confirm });
      setSelection(current);
      setDraft(undefined);
      setConfirmedSwitch(undefined);
      onChange();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  };

  if (!supported) return null;

  return (
    <Stack gap="sm">
      <SettingsList
        groups={[
          {
            id: "deployment",
            title: t("deployment.title", "Cloud deployment"),
            fields: [
              {
                id: "origin",
                type: "custom",
                label: t("deployment.url", "Deployment URL"),
                description: t("deployment.help", "Use the address supplied by your Cloud administrator."),
                disabled: disabled || busy || !selection,
                wide: true,
                render: (control) => (
                  <Input
                    {...control}
                    aria-invalid={Boolean(draft && !target)}
                    type="url"
                    size="sm"
                    value={draft}
                    onChange={(event) => {
                      setDraft(event.target.value);
                      setConfirmedSwitch(undefined);
                    }}
                  />
                ),
              },
            ],
          },
        ]}
      />
      {draft && !target && (
        <Text role="alert" textStyle="label/S/regular" color="fg.error">
          {t("deployment.invalid", "Enter an HTTPS origin such as https://cloud.example.org.")}
        </Text>
      )}
      {confirm && (
        <AlertMessage status="warning" title={t("deployment.confirm", "Switch Cloud deployment?")}>
          {t(
            "deployment.confirmEffect",
            "This signs you out on this device. Local project copies stay available. Sign in at {{origin}} to use its Cloud projects and workspaces.",
            { origin: target ?? "" },
          )}
        </AlertMessage>
      )}
      {error && <CloudError inline message={error} />}
      <HStack flexWrap="wrap">
        <Button
          size="sm"
          variant="primary"
          disabled={disabled || busy || !canSave}
          loading={busy}
          onClick={() => void save()}
        >
          {confirm ? t("deployment.switch", "Switch and sign out") : t("deployment.save", "Save deployment")}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={disabled || busy || !selection || (!confirm && draft === hosted)}
          onClick={() => {
            if (!confirm) setDraft(hosted);
            setConfirmedSwitch(undefined);
          }}
        >
          {confirm ? t("actions.cancel", "Cancel") : t("deployment.useHosted", "Use Prompt Studio Cloud URL")}
        </Button>
      </HStack>
    </Stack>
  );
}
