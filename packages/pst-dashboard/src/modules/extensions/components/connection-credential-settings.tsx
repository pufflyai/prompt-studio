import { Button, Field, HStack, IconButton, Input, type InputProps, Stack, Text } from "@chakra-ui/react";
import type { ExtensionConnectionRecord, SavedExtensionSignIn } from "@pstdio/sdk/api";
import {
  DeleteConfirmationModal,
  ResourceActionMenu,
  type ResourceContextAction,
  SettingsGroup,
  SettingsRow,
} from "@pstdio/ui";
import { Ellipsis } from "lucide-react";
import { type FormEvent, useState } from "react";
import { useTranslation } from "react-i18next";
import { useActionError } from "@/shared/components/use-action-error";
import {
  type ConnectionDefinition,
  matchesConnectionSignIn,
  type useExtensionConnectionActions,
} from "../data/use-extension-connections";

type ConnectionState = Pick<ExtensionConnectionRecord, "configured" | "baseUrl" | "lastCheck">;
type ConnectionActions = ReturnType<typeof useExtensionConnectionActions>;

interface ConnectionCredentialSettingsProps {
  definition: ConnectionDefinition;
  label: string;
  configured?: ConnectionState;
  savedSignIns?: SavedExtensionSignIn[];
  actions: ConnectionActions;
  /** A disabled extension can only have its saved sign-ins removed. */
  removalOnly?: boolean;
}

const key = "projectSettings.extensionsPanel.connections";

const ConnectionField = (props: InputProps & { label: string }) => {
  const { label, disabled, ...input } = props;
  return (
    <Field.Root orientation="horizontal" gap="md" disabled={disabled}>
      <Field.Label flex="1" minW="0" overflowWrap="anywhere" textStyle="label/M/medium">
        {label}
      </Field.Label>
      <Input flex="1" minW="0" {...input} />
    </Field.Root>
  );
};

export const ConnectionMenu = ({ label, actions }: { label: string; actions: ResourceContextAction[] }) => {
  const { t } = useTranslation("projects");
  if (!actions.length) return null;
  return (
    <ResourceActionMenu actions={actions} contentMinWidth="12rem" positioning={{ placement: "bottom-end" }}>
      <IconButton size="xs" variant="ghost" aria-label={t(`${key}.options`, { name: label })}>
        <Ellipsis size={14} />
      </IconButton>
    </ResourceActionMenu>
  );
};

const activeConnection = (fixedOrigin: string | undefined, configured: ConnectionState | undefined) => {
  if (!fixedOrigin || !configured) return configured;
  try {
    if (new URL(configured.baseUrl).origin === fixedOrigin) return configured;
  } catch {
    return undefined;
  }
};

/** What the last request to the service says about the saved credential. */
const connectionStatus = (active: ConnectionState | undefined) => {
  if (!active?.configured) return "notConnected";
  const { lastCheck } = active;
  if (!lastCheck) return "savedUnchecked";
  if (lastCheck.ok) return "connected";
  if (lastCheck.status === 401 || lastCheck.status === 403) return "rejected";
  return lastCheck.status === null ? "unreachable" : "requestFailed";
};

interface ConnectionButtonProps {
  state: ReturnType<typeof connectionStatus>;
  removalOnly?: boolean;
  canRetry: boolean;
  disabled: boolean;
  onConnect: () => void;
  onRetry: () => void;
}

/** The one thing to do next. A working connection needs nothing. */
const ConnectionButton = (props: ConnectionButtonProps) => {
  const { state, removalOnly, canRetry, disabled, onConnect, onRetry } = props;
  const { t } = useTranslation("projects");
  if (removalOnly) return null;
  if (state === "notConnected" || state === "rejected")
    return (
      <Button size="xs" disabled={disabled} onClick={onConnect}>
        {t(state === "rejected" ? `${key}.reconnect` : `${key}.connect`)}
      </Button>
    );
  if (!canRetry || (state !== "unreachable" && state !== "requestFailed")) return null;
  return (
    <Button size="xs" variant="outline" disabled={disabled} onClick={onRetry}>
      {t("opening.retry")}
    </Button>
  );
};

interface ConnectionOptionsInput {
  active: boolean;
  canCheck: boolean;
  canDisconnect: boolean;
  signIns: SavedExtensionSignIn[];
  t: (name: string, values?: Record<string, string>) => string;
  onReconnect: () => void;
  onCheck: () => Promise<void>;
  onDisconnect: () => Promise<void>;
  onRemove: (signIn: SavedExtensionSignIn) => void;
}

const connectionOptions = (input: ConnectionOptionsInput) => {
  const { active, canCheck, canDisconnect, signIns, t } = input;
  const options: ResourceContextAction[] = [];
  if (active) options.push({ key: "reconnect", label: t("reconnect"), onClick: input.onReconnect });
  if (active && canCheck) options.push({ key: "check", label: t("check"), onClick: input.onCheck });
  if (canDisconnect) options.push({ key: "disconnect", label: t("disconnectProject"), onClick: input.onDisconnect });
  const hasOthers = options.length > 0;
  for (const [index, signIn] of signIns.entries())
    options.push({
      key: `remove:${signIn.origin}`,
      label: t("removeSignIn", { origin: new URL(signIn.origin).host }),
      separatorBefore: index === 0 && hasOthers,
      onClick: () => input.onRemove(signIn),
    });
  return options;
};

interface ConnectionFormProps {
  definition: ConnectionDefinition;
  label: string;
  active?: ConnectionState;
  rejected?: string;
  busy: boolean;
  onSubmit: (baseUrl: string, secret: string) => void;
  onCancel: () => void;
}

const ConnectionForm = (props: ConnectionFormProps) => {
  const { definition, label, active, rejected, busy, onSubmit, onCancel } = props;
  const { t } = useTranslation("projects");
  const fixedEndpoint = definition.baseUrl !== undefined;
  const [draftUrl, setBaseUrl] = useState(active?.baseUrl ?? "");
  const [secret, setSecret] = useState("");
  const baseUrl = definition.baseUrl ?? draftUrl;
  // Changing only the address keeps the saved credential.
  const keepsCredential = !fixedEndpoint && Boolean(active?.configured) && !rejected;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    onSubmit(baseUrl, secret);
  };
  return (
    <form aria-label={label} onSubmit={submit}>
      <Stack gap="md" pb="lg">
        {!fixedEndpoint && (
          <ConnectionField
            label={t(`${key}.endpoint`)}
            disabled={busy}
            type="url"
            autoFocus
            value={draftUrl}
            onChange={(event) => setBaseUrl(event.target.value)}
            placeholder="https://"
          />
        )}
        <ConnectionField
          label={t(fixedEndpoint ? `${key}.apiToken` : `${key}.credential`)}
          disabled={busy}
          type="password"
          autoComplete="new-password"
          autoFocus={fixedEndpoint}
          value={secret}
          onChange={(event) => setSecret(event.target.value)}
          placeholder={t(keepsCredential ? `${key}.credentialUnchanged` : `${key}.credentialRequired`)}
        />
        {rejected && !busy && (
          <Text role="alert" color="fg.error" textStyle="paragraph/S/regular">
            {rejected}
          </Text>
        )}
        <HStack gap="xs" justify="end">
          <Button size="xs" variant="outline" disabled={busy} onClick={onCancel}>
            {t(`${key}.cancel`)}
          </Button>
          <Button size="xs" type="submit" loading={busy} disabled={!baseUrl || (!secret && !keepsCredential)}>
            {t(`${key}.connect`)}
          </Button>
        </HStack>
      </Stack>
    </form>
  );
};

export const ConnectionCredentialSettings = (props: ConnectionCredentialSettingsProps) => {
  const { definition, label, savedSignIns, actions: connection, removalOnly } = props;
  const configured = removalOnly ? undefined : props.configured;
  const { showError, errorNotice, clearError } = useActionError();
  const { t } = useTranslation("projects");
  const [form, setForm] = useState<"closed" | "open" | "submitted">("closed");
  const [removing, setRemoving] = useState<SavedExtensionSignIn>();
  const active = activeConnection(definition.baseUrl, configured);
  const signIns = savedSignIns?.filter((item) => matchesConnectionSignIn(item, definition)) ?? [];
  const state = connectionStatus(active);
  const connecting = connection.phase === "configure" || connection.phase === "check";
  // A refused credential keeps the form open, so it can be corrected in place.
  const showForm = form === "open" || (form === "submitted" && state === "rejected");
  const status = t(`${key}.${connecting ? "connecting" : state}`, { status: active?.lastCheck?.status });

  const attempt = async (action: () => Promise<void>) => {
    clearError();
    try {
      await action();
    } catch (error) {
      showError({
        title: t(`${key}.actionFailed`),
        description: error instanceof Error ? error.message : String(error),
      });
    }
  };
  const connect = (baseUrl: string, secret: string) =>
    attempt(async () => {
      setForm("open");
      await connection.run({ action: "configure", baseUrl, secret: secret || undefined });
      try {
        if (definition.supportsCheck) await connection.run({ action: "check" });
      } finally {
        // The credential is saved even when the check itself could not run.
        setForm("submitted");
      }
    });
  const check = () => attempt(() => connection.run({ action: "check" }));

  const options = connectionOptions({
    active: Boolean(active?.configured),
    canCheck: definition.supportsCheck,
    canDisconnect: Boolean(configured) && definition.scope !== "global",
    signIns,
    t: (name, values) => t(`${key}.${name}`, values),
    onReconnect: () => setForm("open"),
    onCheck: check,
    onDisconnect: () => {
      setForm("closed");
      return attempt(() => connection.run({ action: "disconnect" }));
    },
    onRemove: setRemoving,
  });

  return (
    <Stack position="relative" gap="0">
      {errorNotice}
      <SettingsGroup>
        <SettingsRow
          label={label}
          wide
          description={
            <Text as="span" role="status" color={state === "rejected" && !connecting ? "fg.error" : undefined}>
              {status}
              {definition.scope === "global" && ` · ${t(`${key}.globalScope`)}`}
            </Text>
          }
        >
          <HStack gap="xs">
            {!showForm && (
              <ConnectionButton
                state={state}
                removalOnly={removalOnly}
                canRetry={definition.supportsCheck}
                disabled={connection.busy}
                onConnect={() => setForm("open")}
                onRetry={() => void check()}
              />
            )}
            {!connection.busy && <ConnectionMenu label={label} actions={options} />}
          </HStack>
        </SettingsRow>
        {!removalOnly && showForm && (
          <ConnectionForm
            definition={definition}
            label={label}
            active={active}
            rejected={state === "rejected" ? status : undefined}
            busy={connection.busy}
            onSubmit={(baseUrl, secret) => void connect(baseUrl, secret)}
            onCancel={() => setForm("closed")}
          />
        )}
      </SettingsGroup>
      <DeleteConfirmationModal
        open={Boolean(removing)}
        onClose={() => setRemoving(undefined)}
        headline={t(`${key}.removeSignInTitle`)}
        notificationText={t(`${key}.removeSignInWarning`, { name: label })}
        buttonText={t(`${key}.removeSignInConfirm`)}
        onDelete={() =>
          attempt(async () => {
            if (removing) await connection.run({ action: "revoke", baseUrl: removing.origin });
          })
        }
      />
    </Stack>
  );
};
