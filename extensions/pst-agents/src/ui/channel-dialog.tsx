import { Box, Button, CloseButton, Dialog, Field, HStack, Input, Stack, Text } from "@chakra-ui/react";
import { Portal, resolveIconComponent } from "@pstdio/ui";
import { type ReactNode, useState } from "react";
import { type Client, ErrorMessage, LoadingIndicator, type ScreenProps, type Translate, useRead } from "./shared";

const Channels = resolveIconComponent("messages-square");
const Hash = resolveIconComponent("hash");
const Plus = resolveIconComponent("plus");
type ChannelData = Awaited<ReturnType<Client["commands"]["ui.channels.list"]>>;
export type ChannelRow = ChannelData["items"][number];
interface DialogProps {
  t: Translate;
  disabled?: boolean;
  dirty?: boolean;
}

export function ChannelDialog({ t, disabled, children }: DialogProps & { children: ReactNode }) {
  const title = t("channels.title", "Channels");
  return (
    <Dialog.Root lazyMount unmountOnExit placement="center" scrollBehavior="inside">
      <Dialog.Trigger asChild>
        <Button size="sm" type="button" variant="ghost" disabled={disabled}>
          {Channels && <Channels />}
          {title}
        </Button>
      </Dialog.Trigger>
      <Portal>
        <Dialog.Backdrop />
        <Dialog.Positioner p="sm">
          <Dialog.Content maxW="lg" maxH="calc(100dvh - 2rem)">
            <Dialog.Header>
              <Dialog.Title>{title}</Dialog.Title>
              <Dialog.CloseTrigger asChild>
                <CloseButton size="sm" aria-label={t("channels.close", "Close channels")} />
              </Dialog.CloseTrigger>
            </Dialog.Header>
            <Dialog.Body pb="md">{children}</Dialog.Body>
          </Dialog.Content>
        </Dialog.Positioner>
      </Portal>
    </Dialog.Root>
  );
}

interface ChannelListProps extends DialogProps {
  data: ChannelData;
  agentId: string;
  onSave(channel: ChannelRow, enabled: boolean, context: string): Promise<void>;
}
export function ChannelList({ t, dirty, data, agentId, onSave }: ChannelListProps) {
  const [adding, setAdding] = useState(false);
  const [choice, setChoice] = useState<{ channel: ChannelRow; enabled: boolean; context: string }>();
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const choose = (channel: ChannelRow, enabled: boolean) => {
    setError(undefined);
    setChoice({ channel, enabled, context: data.context });
  };
  if (choice) {
    const { channel, enabled, context } = choice;
    return (
      <Stack gap="md">
        <Stack gap="xs">
          <Text textStyle="label/M/medium" overflowWrap="anywhere">
            {channel.label}
          </Text>
          <Text textStyle="label/S/regular" color="fg.muted" overflowWrap="anywhere">
            {[channel.provider, channel.teamId, channel.appId, channel.channelId].filter(Boolean).join(" · ")}
          </Text>
        </Stack>
        <Text textStyle="paragraph/S/regular">
          {enabled
            ? t(
                "channels.confirmAllow",
                "Allow Supervisor to use the saved instructions and project memory in this channel? Everyone in the thread can see its replies.",
              )
            : t(
                "channels.confirmRevoke",
                "Revoke Supervisor access to this channel? Other channels will keep their current access.",
              )}
        </Text>
        <ErrorMessage t={t} error={error} />
        <HStack justify="end">
          <Button
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() => {
              setChoice(undefined);
              setError(undefined);
            }}
          >
            {t("agents.cancel", "Cancel")}
          </Button>
          <Button
            size="sm"
            disabled={busy || (enabled && dirty)}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onSave(channel, enabled, context);
                setChoice(undefined);
                setAdding(false);
              } catch (cause) {
                setError(String(cause));
              } finally {
                setBusy(false);
              }
            }}
          >
            {enabled ? t("channels.allow", "Allow access") : t("channels.revoke", "Revoke access")}
          </Button>
        </HStack>
      </Stack>
    );
  }
  if (adding)
    return <NewChannel t={t} onCancel={() => setAdding(false)} onSelect={(channel) => choose(channel, true)} />;
  return (
    <Stack gap="md">
      <Text textStyle="paragraph/S/regular" color="fg.muted">
        {t(
          "channels.description",
          "Choose which channels can use Supervisor. Connect Slack in Settings → Channels. For incoming messages and bindings, run “Open Slack tools” from the command palette.",
        )}
      </Text>
      <Text textStyle="label/S/regular" overflowWrap="anywhere">
        {t("channels.supervisorId", "Supervisor ID")} · {agentId}
      </Text>
      {dirty && (
        <Text color="fg.muted" textStyle="label/S/regular">
          {t("channels.dirty", "Save or reset your instructions before granting access.")}
        </Text>
      )}
      {data.items.length > 0 && (
        <Stack gap="0" borderWidth="1px" borderRadius="xs" borderColor="border.subtle" divideY="1px">
          {data.items.map((channel) => (
            <HStack key={channel.id} px="sm" py="sm" gap="sm" flexWrap="wrap">
              {Hash && <Hash size={14} />}
              <Stack gap="2xs" flex="1" minW="0">
                <Text textStyle="label/M/medium" truncate title={channel.label}>
                  {channel.label}
                </Text>
                <Text color="fg.muted" textStyle="label/XS/regular" overflowWrap="anywhere">
                  {[channel.provider, channel.teamId, channel.channelId].filter(Boolean).join(" · ")}
                </Text>
              </Stack>
              {!channel.appId ? (
                <Text textStyle="label/XS/regular" color="fg.muted">
                  {t("channels.setup", "Setup required")}
                </Text>
              ) : (
                <HStack gap="2xs">
                  {(!channel.enabled || channel.stale) && (
                    <Button size="xs" variant="outline" disabled={dirty} onClick={() => choose(channel, true)}>
                      {channel.stale ? t("channels.renew", "Renew access") : t("channels.allow", "Allow access")}
                    </Button>
                  )}
                  {channel.enabled && (
                    <Button size="xs" variant="ghost" onClick={() => choose(channel, false)}>
                      {t("channels.revoke", "Revoke access")}
                    </Button>
                  )}
                </HStack>
              )}
            </HStack>
          ))}
        </Stack>
      )}
      {!data.items.length && (
        <Text color="fg.muted" textStyle="paragraph/S/regular">
          {data.unavailable
            ? t("channels.unavailable", "Enable the Channels extension to see saved destinations.")
            : t("channels.empty", "No saved channels yet.")}
        </Text>
      )}
      <Box>
        <Button size="sm" variant="outline" disabled={dirty} onClick={() => setAdding(true)}>
          {Plus && <Plus />}
          {t("channels.add", "Add channel")}
        </Button>
      </Box>
    </Stack>
  );
}

function NewChannel({
  t,
  onCancel,
  onSelect,
}: {
  t: Translate;
  onCancel(): void;
  onSelect(channel: ChannelRow): void;
}) {
  const [fields, setFields] = useState({ appId: "", teamId: "", channelId: "" });
  const labels = {
    appId: t("external.app", "App ID"),
    teamId: t("external.team", "Workspace ID"),
    channelId: t("external.channel", "Channel ID"),
  };
  return (
    <Stack gap="md">
      {(Object.keys(labels) as Array<keyof typeof labels>).map((id) => (
        <Field.Root key={id} required>
          <Field.Label>{labels[id]}</Field.Label>
          <Input
            size="sm"
            value={fields[id]}
            onChange={(event) => setFields({ ...fields, [id]: event.target.value.trim() })}
          />
        </Field.Root>
      ))}
      <HStack justify="end">
        <Button size="sm" variant="ghost" onClick={onCancel}>
          {t("agents.cancel", "Cancel")}
        </Button>
        <Button
          size="sm"
          disabled={Object.values(fields).some((value) => !value)}
          onClick={() =>
            onSelect({
              ...fields,
              id: JSON.stringify(Object.values(fields)),
              revision: "new",
              enabled: false,
              stale: false,
              label: fields.channelId,
              provider: undefined,
            })
          }
        >
          {t("channels.review", "Review access")}
        </Button>
      </HStack>
    </Stack>
  );
}

export function ConnectedChannels({ client, agentId, t, dirty }: ScreenProps & DialogProps) {
  const query = useRead(client, () => client.commands["ui.channels.list"]({ agentId }));
  if (query.error) return <ErrorMessage t={t} error={query.error} onRetry={query.refresh} />;
  if (!query.data) return <LoadingIndicator t={t} />;
  return (
    <ChannelList
      t={t}
      dirty={dirty}
      agentId={agentId}
      data={query.data}
      onSave={async (channel, enabled, expectedContext) => {
        const { appId, teamId, channelId, revision } = channel;
        try {
          await client.commands["external-approve"]({
            agentId,
            appId,
            teamId,
            channelId,
            enabled,
            expectedContext,
            expectedRevision: revision,
          });
        } finally {
          await query.refresh();
        }
      }}
    />
  );
}

export function ManageChannels(props: ScreenProps & DialogProps) {
  return (
    <ChannelDialog t={props.t} disabled={props.disabled}>
      <ConnectedChannels {...props} />
    </ChannelDialog>
  );
}
