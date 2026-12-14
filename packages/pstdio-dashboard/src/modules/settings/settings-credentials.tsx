import { Button, Input, Stack, Text } from "@chakra-ui/react";
import { SettingsContentSkeleton } from "@pstdio/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffectEvent, useLayoutEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { getApiClient } from "@/lib/api";
import type { SettingsCredentialFieldsProps } from "@/workbench/public/react";

export const SettingsCredentials = (props: SettingsCredentialFieldsProps) => {
  const { projectId, extensionId, onDraft, disabled } = props;
  const { t } = useTranslation("projects");
  const client = useQueryClient();
  const key = ["extension-process-environment", projectId, extensionId];
  const {
    data: permission,
    isPending,
    isRefetchError,
    refetch,
  } = useQuery({
    queryKey: key,
    queryFn: () => getApiClient().extensions.processEnvironment.get(projectId, extensionId),
  });
  const fields = useRef(new Map<string, HTMLInputElement>());
  const identity = permission?.sourceIdentity;
  const names = permission?.requested.filter((name) => Object.hasOwn(props.labels, name)) ?? [];
  const entered = () => Array.from(fields.current).filter(([, input]) => input.value.length > 0);
  const save = async (expected: [string, HTMLInputElement][]) => {
    const entries = entered();
    if (
      isRefetchError ||
      !identity ||
      !entries.length ||
      entries.length !== expected.length ||
      expected.some(([name, input]) => fields.current.get(name) !== input)
    )
      throw new Error(t("projectSettings.extensionsPanel.environmentAccess.loadError"));
    const names = entries.map(([name]) => name);
    const updated = await getApiClient()
      .extensions.processEnvironment.grant(projectId, extensionId, {
        sourceIdentity: identity,
        names,
        credentials: Object.fromEntries(entries.map(([name, input]) => [name, input.value])),
      })
      .catch(async (error) => {
        // A stale source must be reloaded before another grant can be issued.
        await refetch();
        throw error;
      });
    client.setQueryData(key, updated);
    // The enabled source can change while the host retires the previous credentials.
    if (
      updated.stale ||
      updated.sourceIdentity !== identity ||
      names.some((name) => !updated.granted.includes(name) || !updated.storedNames?.includes(name))
    )
      throw new Error(t("projectSettings.extensionsPanel.environmentAccess.actionFailed"));
  };

  const updateDraft = () => {
    const inputs = entered();
    onDraft(inputs.length ? { save: () => save(inputs) } : undefined);
  };
  const reconcile = useEffectEvent(updateDraft);
  const scope = JSON.stringify([identity, names, isRefetchError]);
  // Keep the remaining inputs when a refresh removes a field from the same source.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scope is the effective set of mounted inputs.
  useLayoutEffect(() => {
    reconcile();
    return () => onDraft(undefined);
  }, [scope, onDraft]);
  if (isPending) return <SettingsContentSkeleton />;
  const retry = (
    <Stack gap="xs" align="start">
      <Text role="alert" textStyle="paragraph/XS/regular">
        {t("projectSettings.extensionsPanel.environmentAccess.loadError")}
      </Text>
      <Button size="xs" onClick={() => void refetch()}>
        {t("opening.retry")}
      </Button>
    </Stack>
  );
  if (!permission?.storedNames || !names.length) return retry;
  return (
    <Stack gap="sm" key={identity}>
      {isRefetchError && retry}
      <Text textStyle="label/S/medium">{t("projectSettings.extensionsPanel.environmentAccess.credentials")}</Text>
      <Text textStyle="paragraph/XS/regular" color="fg.muted">
        {t("projectSettings.extensionsPanel.environmentAccess.store", { extension: extensionId })}
      </Text>
      {names.map((name) => (
        <Stack key={name} gap="2xs">
          <Text textStyle="label/XS/medium">{props.labels[name]}</Text>
          <Input
            aria-label={props.labels[name]}
            type="password"
            autoComplete="new-password"
            disabled={disabled || isRefetchError}
            placeholder={permission.storedNames?.includes(name) ? "••••••••" : undefined}
            ref={(input) => {
              if (input) fields.current.set(name, input);
              else fields.current.delete(name);
            }}
            onChange={updateDraft}
          />
        </Stack>
      ))}
    </Stack>
  );
};
