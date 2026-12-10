import { Box } from "@chakra-ui/react";
import { renderPaintSnapshot, type WebviewPaintSnapshot } from "pstdio-extensions/bridge/contract";
import type { ExtensionFrameProps } from "pstdio-extensions/bridge/host";
import { useEffect, useRef, useState } from "react";
import { getRuntimeCollections } from "@/lib/sync/collections";
import { getRuntimePaintCache } from "./runtime-paint-cache";

export const usePaintSnapshot = (input: Pick<ExtensionFrameProps, "view" | "props" | "theme" | "visible">) => {
  const cache = getRuntimePaintCache(getRuntimeCollections());
  const container = useRef<HTMLDivElement>(null);
  const { projectId, resource, pageParams, locale, queryScope } = input.props;
  const key = JSON.stringify([
    "snapshot",
    projectId,
    input.view.id,
    input.view.webview.moduleUrl,
    queryScope?.accountId,
    queryScope?.accountOrigin,
    resource,
    pageParams,
    locale,
    input.theme,
  ]);
  const saver = useRef({ key: "", write: (_value: unknown) => {} });
  if (saver.current.key !== key) saver.current = { key, write: projectId ? cache.writer(projectId, key) : () => {} };
  const [hydrated, setHydrated] = useState(false);
  const [painted, setPainted] = useState<string>();
  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    let current = true;
    void cache.ready.then(() => {
      if (current) setHydrated(true);
    });
    return () => {
      current = false;
    };
  }, [cache]);
  useEffect(() => {
    const node = container.current;
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ width: entry.contentRect.width, height: entry.contentRect.height });
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);
  const saved = hydrated && projectId ? (cache.get(projectId, key) as WebviewPaintSnapshot | undefined) : undefined;
  const fits = saved && Math.abs(saved.width - size.width) <= 2 && Math.abs(saved.height - size.height) <= 2;
  const html = input.visible !== false && fits && painted !== key ? renderPaintSnapshot(saved) : null;
  return {
    container,
    html,
    paint(snapshot: WebviewPaintSnapshot) {
      if (
        !snapshot.useful ||
        input.visible === false ||
        !renderPaintSnapshot(snapshot) ||
        !snapshot.rects.some((rect) => rect.text.trim())
      )
        return;
      void globalThis.window?.promptStudioDesktop?.showCachedPresentation?.().catch(() => undefined);
      setPainted(key);
      if (snapshot.fresh && projectId) saver.current.write(snapshot);
    },
    restart() {
      setPainted(undefined);
    },
  };
};

export const PaintSnapshot = (props: { html: string | null }) =>
  props.html ? (
    <Box
      position="absolute"
      inset="0"
      zIndex={1}
      overflow="hidden"
      aria-hidden="true"
      onPointerDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <iframe
        title="Previous view content"
        onLoad={() => void globalThis.window?.promptStudioDesktop?.showCachedPresentation?.().catch(() => undefined)}
        sandbox=""
        srcDoc={props.html}
        referrerPolicy="no-referrer"
        tabIndex={-1}
        width="100%"
        height="100%"
        style={{ border: 0, pointerEvents: "none" }}
      />
    </Box>
  ) : null;
