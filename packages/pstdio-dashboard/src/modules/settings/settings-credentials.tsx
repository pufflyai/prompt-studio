import { Button, Input, Stack, Text } from "@chakra-ui/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLayoutEffect, useRef } from "react";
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
    isError,
    refetch,
  } = useQuery({
    queryKey: key,
    queryFn: () => getApiClient().extensions.processEnvironment.get(projectId, extensionId),
  });
  const fields = useRef(new Map<string, HTMLInputElement>());
  const identity = permission?.sourceIdentity;
  useLayoutEffect(() => {
    if (identity) return () => onDraft(undefined);
  }, [onDraft, identity]);
  if (isError && !permission)
    return (
      <Stack gap="xs" align="start">
        <Text role="alert" textStyle="paragraph/XS/regular">
          {t("projectSettings.extensionsPanel.environmentAccess.loadError")}
        </Text>
        <Button size="xs" onClick={() => void refetch()}>
          {t("opening.retry")}
        </Button>
      </Stack>
    );
  if (!permission?.storedNames || !permission.requested.length) return null;

  const names = permission.requested.filter((name) => Object.hasOwn(props.labels, name));
  if (!names.length) return null;
  const entered = () => Array.from(fields.current).filter(([, input]) => input.value.length > 0);
  const save = async (expected: [string, HTMLInputElement][]) => {
    const entries = entered();
    if (
      !entries.length ||
      entries.length !== expected.length ||
      expected.some(([name, input]) => fields.current.get(name) !== input)
    )
      throw new Error(t("projectSettings.extensionsPanel.environmentAccess.loadError"));
    const names = entries.map(([name]) => name);
    const updated = await getApiClient().extensions.processEnvironment.grant(projectId, extensionId, {
      sourceIdentity: permission.sourceIdentity,
      names,
      credentials: Object.fromEntries(entries.map(([name, input]) => [name, input.value])),
    });
    client.setQueryData(key, updated);
  };

  return (
    <Stack gap="sm" key={identity}>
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
            disabled={disabled}
            placeholder={permission.storedNames?.includes(name) ? "••••••••" : undefined}
            ref={(input) => {
              if (input) fields.current.set(name, input);
              else fields.current.delete(name);
            }}
            onChange={() => {
              const inputs = entered();
              onDraft(inputs.length ? { save: () => save(inputs) } : undefined);
            }}
          />
        </Stack>
      ))}
    </Stack>
  );
};
