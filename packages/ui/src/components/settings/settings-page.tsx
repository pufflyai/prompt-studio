import { Button, HStack, Stack } from "@chakra-ui/react";
import { RotateCcw, Save } from "lucide-react";
import { type ReactNode, useState } from "react";
import { ActionErrorSlot } from "../primitives/action-error-slot";
import { AlertMessage } from "../primitives/alert";
import { ScrollArea } from "../primitives/scroll-area";

export interface SettingsChanges {
  dirty: boolean;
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
    <div
      className="pstdio-stack"
      style={{ position: "relative", gap: "var(--pstdio-space-md)", alignItems: "end", minWidth: 0, maxWidth: "100%" }}
    >
      <div className="pstdio-row" style={{ gap: "var(--pstdio-space-lg)", flexShrink: "0" }}>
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
          Save
        </Button>
      </div>
      {error ? (
        <ActionErrorSlot edge="below">
          <AlertMessage compact status="error" title={error} onClose={() => setError(undefined)} />
        </ActionErrorSlot>
      ) : null}
    </div>
  );
};
export const SettingsPage = (props: SettingsPageProps) => (
  <div className="pstdio-stack" style={{ height: "100%", minHeight: 0, gap: 0, minWidth: 0, width: "100%" }}>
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
      <div
        className="pstdio-row"
        style={{
          justifyContent: "space-between",
          gap: "var(--pstdio-space-lg)",
          minHeight: "calc(var(--ui-spacing) * 8)",
          minWidth: 0,
        }}
      >
        <HStack as="h1" gap="sm" textStyle="heading/S" flex="1" minW="0">
          {props.icon}
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{props.title}</span>
        </HStack>
        <div
          className="pstdio-row"
          style={{ gap: "var(--pstdio-space-lg)", flexShrink: "0", minWidth: 0, maxWidth: "100%" }}
        >
          {props.changes ? <SettingsActions {...props.changes} /> : null}
          {props.headerActions}
        </div>
      </div>
      {props.description}
    </Stack>
    {props.contentLayout ? (
      <div className="pstdio-stack" style={{ flex: "1", minHeight: 0, minWidth: 0, gap: 0, overflow: "hidden" }}>
        {props.children}
      </div>
    ) : (
      <ScrollArea contentProps={{ style: { minHeight: "100%" } }} style={{ flex: 1, minHeight: 0 }}>
        <Stack minH="full" gap="lg" px="lg" pb="lg" maxW="3xl" w="full" minW="0" mx="auto">
          {props.children}
        </Stack>
      </ScrollArea>
    )}
  </div>
);
