import { Activity, type ReactNode, startTransition, useContext, useEffect, useState } from "react";
import type { WorkbenchPanelRenderInput, WorkbenchRendererRegistration } from "../../model";
import { afterPaint } from "../shared/after-paint";
import { ViewActivityContext, ViewPreviewContext } from "../shared/view-activity-context";

interface WorkbenchWidgetContentsProps {
  input: WorkbenchPanelRenderInput;
  renderer: WorkbenchRendererRegistration;
  defer: boolean;
  webview?: boolean;
  terminal?: boolean;
}

export const WorkbenchWidgetContents = (props: WorkbenchWidgetContentsProps) => {
  const { input, renderer, defer, webview } = props;
  const active = useContext(ViewActivityContext);
  const preview = useContext(ViewPreviewContext);
  // Static rendering has no browser paint cycle to wait for.
  const [mounted, setMounted] = useState(!defer || typeof requestAnimationFrame !== "function");
  useEffect(() => {
    if (mounted) return;
    const controller = new AbortController();
    void afterPaint(controller.signal).then(
      () => startTransition(() => setMounted(true)),
      () => undefined,
    );
    return () => controller.abort();
  }, [mounted]);
  // Keep mounted panels intact when resources, placements, or regions change.
  if (!mounted) return null;
  const content = renderer.render({ ...input, visible: (input.visible ?? true) && active }) as ReactNode;
  // Webviews keep their bridge connected and receive visibility inside their document.
  if (webview) return content;
  if (props.terminal) {
    return (
      <TerminalActivity renderer={renderer} active={active || preview} open={input.placementOpen !== false}>
        {content}
      </TerminalActivity>
    );
  }
  return <Activity mode={active || preview ? "visible" : "hidden"}>{content}</Activity>;
};

// Hiding Activity tears down xterm and replays its entire screen on return.
// Keep the connected renderer while the presentation hides it. A replacement
// in a hidden project must still wait for activation before it can open a shell.
const TerminalActivity = (props: {
  renderer: WorkbenchRendererRegistration;
  active: boolean;
  open: boolean;
  children: ReactNode;
}) => {
  const { active, renderer, open, children } = props;
  const [connected, setConnected] = useState(active && open ? renderer : undefined);
  useEffect(() => {
    if (!open || active) setConnected(open ? renderer : undefined);
    else setConnected((current) => (current === renderer ? current : undefined));
  }, [open, active, renderer]);
  const keepAlive = open && connected === renderer;
  return <Activity mode={active || keepAlive ? "visible" : "hidden"}>{children}</Activity>;
};
