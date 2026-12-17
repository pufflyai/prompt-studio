import { Button, HStack, Input, Stack, Text } from "@chakra-ui/react";
import { createRequest } from "@pstdio/sdk/client";
import { SettingsContentSkeleton, SettingsGroup, SettingsRow } from "@pstdio/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { apiClientOptions, getApiClient } from "@/lib/api";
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
  const [removal, setRemoval] = useState<{ identity?: string; names: string[] }>({ names: [] });
  const removing = removal.identity === identity ? removal.names.filter((name) => names.includes(name)) : [];
  // A field that disappears must not restore a pending deletion when it returns.
  if (removing.length !== removal.names.length) setRemoval({ identity, names: removing });
  const entered = () =>
    Array.from(fields.current).filter(([name, input]) => removing.includes(name) || input.value.length > 0);
  const save = async (expected: [string, HTMLInputElement][]) => {
    const entries = entered();
    if (
      isRefetchError ||
      !identity ||
      !entries.length ||
      entries.length !== expected.length ||
      expected.some(([name, input]) => fields.current.get(name) !== input)
    )
      throw new Error(t("projectSettings.extensionsPanel.credentials.loadError"));
    const names = entries.map(([name]) => name);
    const api = getApiClient().extensions.processEnvironment;
    const update = removing.length
      ? createRequest(apiClientOptions())<Awaited<ReturnType<typeof api.get>>>(
          `/v1/projects/${encodeURIComponent(projectId)}/extension-process-environment/${encodeURIComponent(extensionId)}`,
          {
            method: "PATCH",
            body: {
              sourceIdentity: identity,
              credentials: Object.fromEntries(
                entries.map(([name, input]) => [name, removing.includes(name) ? null : input.value]),
              ),
            },
          },
        )
      : api.grant(projectId, extensionId, {
          sourceIdentity: identity,
          names,
          credentials: Object.fromEntries(entries.map(([name, input]) => [name, input.value])),
        });
    const updated = await update.catch(async (error) => {
      // A stale source must be reloaded before another grant can be issued.
      await refetch();
      throw error;
    });
    client.setQueryData(key, updated);
    // The enabled source can change while the host retires the previous credentials.
    if (
      updated.stale ||
      updated.sourceIdentity !== identity ||
      names.some((name) =>
        removing.includes(name)
          ? updated.granted.includes(name) || updated.storedNames?.includes(name)
          : !updated.granted.includes(name) || !updated.storedNames?.includes(name),
      )
    )
      throw new Error(t("projectSettings.extensionsPanel.credentials.actionFailed"));
    return { hasCredentials: updated.granted.length > 0 };
  };

  const updateDraft = () => {
    const inputs = entered();
    onDraft(
      inputs.length
        ? { save: () => save(inputs), removeOnly: inputs.every(([name]) => removing.includes(name)) }
        : undefined,
    );
  };
  const reconcile = useEffectEvent(updateDraft);
  const scope = JSON.stringify([identity, names, isRefetchError, removing]);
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
        {t("projectSettings.extensionsPanel.credentials.loadError")}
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
      <SettingsGroup title={t("projectSettings.extensionsPanel.credentials.title")}>
        {names.map((name) => {
          const remove = removing.includes(name);
          const stored = permission.storedNames?.includes(name);
          let placeholder = stored ? "••••••••" : undefined;
          const granted = permission.granted.includes(name);
          if (granted && !stored) placeholder = t("projectSettings.extensionsPanel.credentials.serverValue");
          if (remove) placeholder = t("projectSettings.extensionsPanel.credentials.pendingRemoval");
          return (
            <SettingsRow key={name} label={props.labels[name]} disabled={disabled} wide>
              {(control) => (
                <HStack gap="sm">
                  <Input
                    {...control}
                    type="password"
                    autoComplete="new-password"
                    disabled={disabled || remove}
                    placeholder={placeholder}
                    ref={(input) => {
                      if (input) fields.current.set(name, input);
                      else fields.current.delete(name);
                    }}
                    onChange={updateDraft}
                  />
                  {(granted || remove) && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={disabled}
                      aria-label={t(
                        remove
                          ? "projectSettings.extensionsPanel.credentials.undoLabel"
                          : "projectSettings.extensionsPanel.credentials.removeLabel",
                        { label: props.labels[name] },
                      )}
                      onClick={() =>
                        setRemoval({
                          identity,
                          names: remove ? removing.filter((item) => item !== name) : [...removing, name],
                        })
                      }
                    >
                      {t(
                        remove
                          ? "projectSettings.extensionsPanel.credentials.undo"
                          : "projectSettings.extensionsPanel.credentials.remove",
                      )}
                    </Button>
                  )}
                </HStack>
              )}
            </SettingsRow>
          );
        })}
      </SettingsGroup>
    </Stack>
  );
};
