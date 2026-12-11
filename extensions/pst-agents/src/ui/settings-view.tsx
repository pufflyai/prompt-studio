import { Button, HStack, Stack, Tabs, Text } from "@chakra-ui/react";
import { ScrollArea } from "@pstdio/ui";
import type { ReactNode } from "react";
import { ErrorMessage, type Translate } from "./shared";

interface SettingsViewProps {
  t: Translate;
  section?: string;
  error?: string;
  onRetry?(): void;
  onConfiguration?(): void;
  onExternalApproval?(): void;
  instructions?: ReactNode;
  memory?: ReactNode;
  routines?: ReactNode;
}
export function SettingsView(props: SettingsViewProps) {
  const { t, section, error, onRetry, onConfiguration, onExternalApproval, instructions, memory, routines } = props;
  return (
    <Stack h="100dvh" minH="0" p="md" gap="sm">
      <ErrorMessage error={error} onRetry={onRetry} t={t} />
      {(onConfiguration || onExternalApproval) && (
        <HStack flexWrap="wrap">
          {onConfiguration && (
            <Button size="sm" variant="outline" onClick={onConfiguration}>
              {t("agents.configuration", "Agent configuration")}
            </Button>
          )}
          {onExternalApproval && (
            <Button size="sm" variant="outline" onClick={onExternalApproval}>
              {t("external.approve", "Approve an agent for a Slack channel")}
            </Button>
          )}
        </HStack>
      )}
      {instructions ? (
        <Tabs.Root
          defaultValue={section ?? "instructions"}
          lazyMount
          unmountOnExit={false}
          display="flex"
          flexDirection="column"
          flex="1"
          minH="0"
        >
          <Tabs.List>
            <Tabs.Trigger value="instructions">{t("agents.identity", "Instructions")}</Tabs.Trigger>
            <Tabs.Trigger value="memory">{t("agents.memory", "Memory")}</Tabs.Trigger>
            <Tabs.Trigger value="routines">{t("routines.title", "Routines")}</Tabs.Trigger>
          </Tabs.List>
          <ScrollArea flex="1" minH="0" viewportProps={{ "aria-label": t("agents.settings", "Settings") }}>
            <Tabs.Content value="instructions">{instructions}</Tabs.Content>
            <Tabs.Content value="memory">{memory}</Tabs.Content>
            <Tabs.Content value="routines">{routines}</Tabs.Content>
          </ScrollArea>
        </Tabs.Root>
      ) : (
        <Text role="status">{t("agents.loading", "Loading…")}</Text>
      )}
    </Stack>
  );
}
