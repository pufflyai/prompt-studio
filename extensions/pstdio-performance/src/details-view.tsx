import "@pstdio/ui/style.css";
import { Box } from "@chakra-ui/react";
import { createWebviewClient, defineExtensionView } from "@pstdio/sdk/extensions";
import { useWebviewCommandQuery, useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { useEffect, useState, useSyncExternalStore } from "react";
import { createRoot } from "react-dom/client";
import {
  PerformancePopoverContent,
  type PerformancePopoverContentProps,
} from "./components/performance-popover-content";
import { PerformanceRoot } from "./components/performance-root";
import { createPerformanceActions } from "./performance-actions";
import { createSnapshotQuery } from "./snapshot-query";

const Details = ({ client }: { client: ReturnType<typeof createWebviewClient> }) => {
  const { performance } = client;
  const visible = useWebviewVisibility();
  const [contentHeight, setContentHeight] = useState<number>();
  const [query] = useState(() => createSnapshotQuery(client));
  const { data, error: readError } = useWebviewCommandQuery(query, visible);
  const [prepared, setPrepared] = useState<typeof data>();
  const snapshot = data === undefined ? prepared : data;
  const [actions] = useState(() =>
    createPerformanceActions({
      readOverlay: async () => (await performance.state()).renderOverlay,
      writeOverlay: performance.setRenderOverlayEnabled,
      async copy() {
        // Copy the latest reading, not the one this view last drew.
        const latest = await performance.snapshot();
        if (!latest) return false;
        await navigator.clipboard.writeText(JSON.stringify(latest, null, 2));
        return true;
      },
      async setPaused(id, paused) {
        await (paused ? performance.pauseExtension(id) : performance.resumeExtension(id));
        await query.refresh().catch(() => {});
      },
    }),
  );
  const { renderOverlay, overlayIntent, copying, pendingExtensions } = useSyncExternalStore(
    actions.subscribe,
    actions.snapshot,
  );
  useEffect(() => {
    const controller = new AbortController();
    void query.read(controller.signal).then(
      (reading) => {
        if (!controller.signal.aborted) setPrepared(reading);
      },
      () => {},
    );
    void actions.refreshOverlay(controller.signal);
    return () => controller.abort();
  }, [actions, query]);
  const [copied, setCopied] = useState(false);
  // The check mark confirms one copy, then the button offers to copy again.
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2_000);
    return () => clearTimeout(timer);
  }, [copied]);
  const [error, setError] = useState<PerformancePopoverContentProps["actionError"]>();
  useEffect(() => {
    if (!visible || snapshot === undefined) return;
    const controller = new AbortController();
    void actions.refreshOverlay(controller.signal);
    return () => controller.abort();
  }, [actions, visible, snapshot]);
  const run = (action: Promise<unknown>, source: NonNullable<typeof error>["source"] = "metrics") => {
    setError(undefined);
    action.catch((cause) => setError({ message: String(cause), source }));
  };
  const copy = async () => {
    if (await actions.copy()) setCopied(true);
  };

  return (
    <Box minH={contentHeight === undefined ? undefined : `${contentHeight}px`}>
      <PerformancePopoverContent
        onContentHeightChange={setContentHeight}
        snapshot={snapshot}
        error={readError?.message}
        copied={copied}
        copying={copying}
        pendingExtensions={pendingExtensions}
        renderOverlay={{
          state: renderOverlay && { ...renderOverlay, enabled: overlayIntent ?? renderOverlay.enabled },
          pending: overlayIntent !== undefined,
          onEnabledChange: (enabled) => run(actions.setOverlay(enabled), "render-overlay"),
        }}
        actionError={error}
        onCopy={() => run(copy())}
        onDismissActionError={() => setError(undefined)}
        onPause={(installedExtensionId) => run(actions.setPaused(installedExtensionId, true))}
        onResume={(installedExtensionId) => run(actions.setPaused(installedExtensionId, false))}
      />
    </Box>
  );
};

export default defineExtensionView({
  render(context) {
    const client = createWebviewClient(context.host);
    const root = createRoot(context.mount);
    // The full content height is reported to the host. Scrolling belongs to the layout inside that measurement.
    const bodyStyle = context.mount.ownerDocument.body.style;
    const previousOverflow = bodyStyle.getPropertyValue("overflow-y");
    const previousPriority = bodyStyle.getPropertyPriority("overflow-y");
    bodyStyle.setProperty("overflow-y", "hidden", "important");
    root.render(
      <PerformanceRoot context={context} preload>
        <Details client={client} />
      </PerformanceRoot>,
    );
    return () => {
      root.unmount();
      client.queries.dispose();
      bodyStyle.setProperty("overflow-y", previousOverflow, previousPriority);
    };
  },
});
