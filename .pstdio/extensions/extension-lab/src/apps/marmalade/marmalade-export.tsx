import { Button, HStack, Text } from "@chakra-ui/react";
import { createWebviewClient } from "@pstdio/sdk/extensions";
import { AlertMessage } from "@pstdio/ui";
import { useLayoutEffect, useRef, useState } from "react";
import { useExampleView } from "../../view-context";
import type { marmaladeCommands } from "./marmalade-commands";
import { marmaladeStore } from "./marmalade-store";

type Feedback = { kind: "idle" | "saving" | "saved" | "cancelled" | "initiated" } | { kind: "failed"; message: string };

export const MarmaladeExport = () => {
  const { resource, projectId } = useExampleView();
  if (!resource?.id || !resource.type) return null;
  return (
    <ExportButton
      key={JSON.stringify([projectId, resource.projectId, resource.extensionId, resource.type, resource.id])}
    />
  );
};

const ExportButton = () => {
  const { host, t = (_key, fallback) => fallback } = useExampleView();
  const exportLabel = t("marmalade.export.label", "Export SVG") ?? "Export SVG";
  const [feedback, setFeedback] = useState<Feedback>({ kind: "idle" });
  const active = useRef<AbortController | null>(null);
  useLayoutEffect(() => () => active.current?.abort(), []);
  const run = async () => {
    if (active.current) return;
    const client = createWebviewClient<typeof marmaladeCommands>(host.bridge);
    active.current = new AbortController();
    const { signal } = active.current;
    setFeedback({ kind: "saving" });
    try {
      const documentId = await marmaladeStore.prepareExport();
      signal.throwIfAborted();
      const file = await client.commands["marmalade.export"]({ documentId });
      signal.throwIfAborted();
      const result = await client.files.save({
        name: file.fileName,
        mimeType: file.mimeType,
        data: new TextEncoder().encode(file.svg),
      });
      if (!signal.aborted) setFeedback({ kind: result.status });
    } catch (error) {
      if (!signal.aborted)
        setFeedback({ kind: "failed", message: error instanceof Error ? error.message : String(error) });
    } finally {
      active.current = null;
    }
  };
  const labels = {
    idle: "",
    saving: "Exporting SVG…",
    saved: "SVG saved",
    cancelled: "Export cancelled",
    initiated: "Download started",
  };
  return (
    <>
      <Button size="xs" variant="ghost" disabled={feedback.kind === "saving"} onClick={() => void run()}>
        {exportLabel}
      </Button>
      {feedback.kind === "failed" ? (
        <AlertMessage
          compact
          status="error"
          title="Could not export SVG"
          position="absolute"
          bottom="full"
          insetInlineStart="0"
          mb="sm"
          w="xs"
          zIndex="docked"
          onClose={() => setFeedback({ kind: "idle" })}
          endElement={
            <Button size="xs" onClick={() => void run()}>
              Retry
            </Button>
          }
        >
          {feedback.message}
        </AlertMessage>
      ) : null}
      {feedback.kind !== "failed" && feedback.kind !== "idle" ? (
        <HStack
          position="absolute"
          bottom="full"
          insetInlineStart="0"
          mb="sm"
          whiteSpace="nowrap"
          zIndex="docked"
          bg="bg.panel"
          borderRadius="xs"
          px="sm"
          py="xs"
        >
          <Text role="status" textStyle="label/XS" color="fg.muted">
            {labels[feedback.kind]}
          </Text>
        </HStack>
      ) : null}
    </>
  );
};
