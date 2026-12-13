import { Button, HStack, IconButton, Stack, Text } from "@chakra-ui/react";
import { LogoLoader, resolveIconComponent, ScrollArea, Tooltip } from "@pstdio/ui";
import type { ReactNode } from "react";
import { ErrorMessage, LoadingIndicator, type Translate } from "./shared";

interface SettingsViewProps {
  t: Translate;
  section?: string;
  error?: string;
  onRetry?(): void;
  instructions?: ReactNode;
  memory?: ReactNode;
  routines?: ReactNode;
}
const Gear = resolveIconComponent("settings");

export function InstructionsHeader({
  t,
  busy,
  dirty,
  channels,
  onConfiguration,
  onReset,
  onSave,
}: {
  t: Translate;
  busy?: boolean;
  dirty: boolean;
  channels?: ReactNode;
  onConfiguration?(): void;
  onReset(): void;
  onSave(): void;
}) {
  const config = t("agents.configuration", "Supervisor configuration");
  return (
    <HStack justify="space-between" flexWrap="wrap">
      <Text as="h2" textStyle="label/M/medium">
        {t("agents.identity", "Instructions")}
      </Text>
      <HStack gap="xs" flexWrap="wrap">
        {channels}
        {onConfiguration && (
          <Tooltip content={config}>
            <IconButton
              size="sm"
              type="button"
              aria-label={config}
              variant="ghost"
              disabled={busy}
              onClick={onConfiguration}
            >
              {Gear && <Gear />}
            </IconButton>
          </Tooltip>
        )}
        <Button size="sm" variant="ghost" disabled={busy || !dirty} onClick={onReset}>
          {t("agents.reset", "Reset")}
        </Button>
        <Button
          size="sm"
          loading={busy}
          spinner={<LogoLoader boxSize="4" color="currentColor" />}
          disabled={busy || !dirty}
          onClick={onSave}
        >
          {t("agents.save", "Save")}
        </Button>
      </HStack>
    </HStack>
  );
}

export function SettingsView(props: SettingsViewProps) {
  const { t, section = "instructions", error, onRetry, instructions, memory, routines } = props;
  const titles = {
    instructions: t("agents.identity", "Instructions"),
    memory: t("agents.memories", "Memories"),
    routines: t("routines.title", "Routines"),
  };
  const key = section === "memory" || section === "routines" ? section : "instructions";
  const content = { instructions, memory, routines }[key];
  return (
    <Stack h="100dvh" maxH="full" minH="0" gap="0">
      <ErrorMessage error={error} onRetry={onRetry} t={t} />
      <ScrollArea flex="1" minH="0" viewportProps={{ "aria-label": titles[key] }}>
        <Stack padding="md" gap="md" maxW="3xl" mx="auto" width="full">
          {content ?? (!error && <LoadingIndicator t={t} />)}
        </Stack>
      </ScrollArea>
    </Stack>
  );
}
