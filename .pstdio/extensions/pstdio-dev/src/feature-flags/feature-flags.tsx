import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import type { ExtensionViewRenderContext } from "@pstdio/sdk/extensions";
import {
  AlertMessage,
  PopoverHeader,
  ReadErrorRecovery,
  ScrollArea,
  SettingsContentSkeleton,
  Switch,
} from "@pstdio/ui";
import { Flag } from "lucide-react";

export type Flags = {
  notifications_enabled: boolean;
  machine_tokens_enabled: boolean;
  teams_enabled: boolean;
  managed_extensions_enabled: boolean;
};

interface FlagControl {
  pending?: boolean;
  onChange: (checked: boolean) => void;
  failure?: { message: string; dismiss(): void; retry(): void } | null;
}

interface FeatureFlagsProps {
  t: ExtensionViewRenderContext["t"];
  flags?: Flags;
  error?: string;
  onRetry: () => void;
  controls: Record<keyof Flags, FlagControl>;
}

export const FeatureFlags = (props: FeatureFlagsProps) => {
  const { t, flags, error, onRetry, controls } = props;
  const alert = (message: string, retry: () => void, onDismiss: () => void) => (
    <AlertMessage
      compact
      position="absolute"
      insetInline="0"
      width="full"
      maxH="4rem"
      status="error"
      title={message}
      onClose={onDismiss}
      closeLabel={t("flags.dismiss", "Dismiss alert")}
      endElement={
        <Button size="xs" onClick={retry}>
          {t("flags.retry", "Retry")}
        </Button>
      }
    />
  );
  const rows = [
    {
      key: "notifications_enabled",
      name: t("flags.notifications", "Notifications"),
      description: t("flags.notificationsHint", "Show the inbox and its shortcut."),
    },
    {
      key: "machine_tokens_enabled",
      name: t("flags.tokens", "Machine tokens"),
      description: t("flags.tokensHint", "Manage tokens in project settings."),
    },
    {
      key: "teams_enabled",
      name: t("flags.teams", "Teams"),
      description: t("flags.teamsHint", "Show team accounts in Projects and team settings in the Cloud extension."),
    },
    {
      key: "managed_extensions_enabled",
      name: t("flags.managedExtensions", "Managed Extensions"),
      description: t("flags.managedExtensionsHint", "Show extension policies in Teams when Teams is enabled."),
    },
  ] as const;
  return (
    <Stack gap="0" maxH="100dvh" minH="0" overflow="hidden">
      <PopoverHeader flexShrink="0" icon={<Flag size="1em" />} title={t("flags.title", "Feature flags")} />
      <ScrollArea minH="0" contentProps={{ paddingX: "md", paddingBottom: "md" }}>
        <Stack gap="xs">
          <Text color="fg.muted" textStyle="paragraph/S/regular">
            {t("flags.scope", "Changes apply to all projects on this installation.")}
          </Text>
          {flags &&
            rows.map(({ key, name, description }) => {
              const { pending, onChange, failure } = controls[key];
              const checked = pending ?? flags[key];
              return (
                <HStack key={key} gap="md" justify="space-between">
                  <Stack flex="1" minW="0" minH="4rem" justify="center" position="relative">
                    <Stack gap="2xs" visibility={failure ? "hidden" : "visible"}>
                      <Text textStyle="label/S/medium">{name}</Text>
                      <Text textStyle="paragraph/S/regular" color="fg.muted">
                        {description}
                      </Text>
                    </Stack>
                    {failure && alert(`${name} — ${failure.message}`, failure.retry, failure.dismiss)}
                  </Stack>
                  <Switch
                    checked={checked}
                    inputProps={{ "aria-label": name, checked }}
                    onCheckedChange={({ checked }) => onChange(checked)}
                  />
                </HStack>
              );
            })}
          {!flags && !error && <SettingsContentSkeleton />}
          {error && <ReadErrorRecovery title={error} retry={onRetry} retryLabel={t("flags.retry", "Retry")} />}
        </Stack>
      </ScrollArea>
    </Stack>
  );
};
