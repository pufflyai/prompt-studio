import { Button, HStack, Stack, Switch, Text } from "@chakra-ui/react";
import { Activity, ScrollArea } from "@pstdio/ui";
import { ResourceActivityFeed, type ResourceActivityFeedItem } from "@pstdio/ui/rich-text";
import type { ReactNode } from "react";
import { ErrorMessage, type Translate } from "./shared";

export interface ActivityViewProps {
  t: Translate;
  enabled: boolean;
  busy?: boolean;
  error?: string;
  draft: string;
  loading?: boolean;
  items: readonly ResourceActivityFeedItem[];
  end?: ReactNode;
  onDraft(value: string): void;
  onSubmit(): void;
  onSettings(): void;
  onToggle(enabled: boolean): void;
  onAction(actionId: string, itemId: string): void;
  onRetry?(): void;
}
export function ActivityView(props: ActivityViewProps) {
  const {
    t,
    enabled,
    busy,
    error,
    draft,
    loading,
    items,
    end,
    onDraft,
    onSubmit,
    onSettings,
    onToggle,
    onAction,
    onRetry,
  } = props;
  return (
    <Stack h="100dvh" minH="0" gap="0">
      <HStack p="sm" borderBottomWidth="1px" borderColor="border.subtle">
        <Switch.Root checked={enabled} disabled={busy} onCheckedChange={({ checked }) => onToggle(checked)}>
          <Switch.HiddenInput />
          <Switch.Control>
            <Switch.Thumb />
          </Switch.Control>
          <Switch.Label>{t("agents.agentOn", "Supervisor On")}</Switch.Label>
        </Switch.Root>
        <Button ml="auto" variant="outline" size="sm" onClick={onSettings}>
          {t("agents.settings", "Settings")}
        </Button>
      </HStack>
      <ScrollArea flex="1" minH="0" viewportProps={{ "aria-label": t("agents.activity", "Activity") }}>
        <Stack p="md" w="full">
          <ResourceActivityFeed
            items={items}
            isLoading={loading}
            emptyTitle={t("agents.emptyActivity", "No activity yet")}
            emptyDescription={t("agents.startTask", "Give the Supervisor a task to get started.")}
            onActionSelect={(action, item) => onAction(action.id, item.id)}
          />
          {end}
        </Stack>
      </ScrollArea>
      <Stack p="md" pb="4xl">
        <ErrorMessage error={error} onRetry={onRetry} t={t} />
        <Activity.Composer
          value={draft}
          onChange={onDraft}
          onSubmit={() => {
            if (!busy && enabled) onSubmit();
          }}
          actions={
            !enabled ? (
              <Text color="fg.muted">{t("agents.offTaskHint", "Turn the Supervisor On to submit this draft.")}</Text>
            ) : undefined
          }
          placeholder={t("agents.taskPlaceholder", "Give the Supervisor a task")}
          submitLabel={t("agents.wake", "Send task")}
        />
      </Stack>
    </Stack>
  );
}
