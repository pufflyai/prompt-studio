import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import { RotateCcw, Save } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ActionErrorSlot } from "../primitives/action-error-slot";
import { AlertMessage } from "../primitives/alert";
import { ScrollArea } from "../primitives/scroll-area";

export interface SettingsChanges {
  dirty: boolean;
  saveLabel?: string;
  saving?: boolean;
  disabled?: boolean;
  onSave: () => void | Promise<void>;
  onReset: () => void | Promise<void>;
}
export interface SettingsPageProps {
  title: string;
  icon?: ReactNode;
  changes?: SettingsChanges;
  description?: ReactNode;
  headerActions?: ReactNode;
  /** Views own scrolling in fill mode; full-width also expands the page header. */
  contentLayout?: "fill" | "full-width";
  children: ReactNode;
}
export const SettingsActions = (props: SettingsChanges) => {
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const run = async (action: () => void | Promise<void>) => {
    setError(undefined);
    setPending(true);
    try {
      await action();
    } catch (error) {
      setError(error instanceof Error ? error.message : String(error));
    } finally {
      setPending(false);
    }
  };
  if (!props.dirty) return null;
  return (
    <Stack position="relative" gap="xs" align="end" minW="0" maxW="full">
      <HStack gap="sm" flexShrink="0">
        <Button
          size="sm"
          variant="ghost"
          disabled={!props.dirty || props.saving || pending}
          onClick={() => void run(props.onReset)}
        >
          <RotateCcw />
          Reset
        </Button>
        <Button
          size="sm"
          variant="primary"
          loading={props.saving || pending}
          disabled={!props.dirty || props.disabled || props.saving || pending}
          onClick={() => void run(props.onSave)}
        >
          <Save />
          {props.saveLabel ?? "Save"}
        </Button>
      </HStack>
      {error ? (
        <ActionErrorSlot edge="below-end">
          <AlertMessage compact status="error" title={error} onClose={() => setError(undefined)} />
        </ActionErrorSlot>
      ) : null}
    </Stack>
  );
};
export const SettingsPage = (props: SettingsPageProps) => (
  <Stack h="full" minH="0" gap="0" minW="0" w="full">
    <Stack
      as="header"
      flexShrink="0"
      gap="sm"
      p="lg"
      pb="md"
      maxW={props.contentLayout === "full-width" ? undefined : "3xl"}
      w="full"
      mx="auto"
    >
      <HStack justify="space-between" gap="sm" minH="8" minW="0">
        <HStack as="h1" gap="sm" textStyle="heading/S" flex="1" minW="0">
          {props.icon}
          <Text as="span" truncate>
            {props.title}
          </Text>
        </HStack>
        <HStack gap="sm" flexShrink="0" minW="0" maxW="full">
          {props.changes ? <SettingsActions {...props.changes} /> : null}
          {props.headerActions}
        </HStack>
      </HStack>
      {props.description}
    </Stack>
    {props.contentLayout ? (
      <Stack flex="1" minH="0" minW="0" gap="0" overflow="hidden">
        {props.children}
      </Stack>
    ) : (
      <ScrollArea flex="1" minH="0" contentProps={{ minH: "full" }}>
        <Stack minH="full" gap="lg" px="lg" pb="lg" maxW="3xl" w="full" minW="0" mx="auto">
          {props.children}
        </Stack>
      </ScrollArea>
    )}
  </Stack>
);
