import { Activity, startTransition, useContext, useEffect, useState } from "react";
import type { WorkbenchPanelRenderInput, WorkbenchRendererRegistration } from "../../model";
import { ViewContent } from "../../renderers/view-content";
import { afterPaint } from "../shared/after-paint";
import { ViewActivityContext, ViewPreviewContext } from "../shared/view-activity-context";

interface WorkbenchWidgetContentsProps {
  input: WorkbenchPanelRenderInput;
  renderer: WorkbenchRendererRegistration;
  defer: boolean;
  webview?: boolean;
}

export const WorkbenchWidgetContents = (props: WorkbenchWidgetContentsProps) => {
  const { input, renderer, defer, webview } = props;
  const active = useContext(ViewActivityContext);
  const preview = useContext(ViewPreviewContext);
  const visible = (input.visible ?? true) && active;
  // Static rendering has no browser paint cycle to wait for.
  const [painted, setPainted] = useState(!defer || typeof requestAnimationFrame !== "function");
  const [mounted, setMounted] = useState(painted);
  useEffect(() => {
    if (painted) return;
    const controller = new AbortController();
    void afterPaint(controller.signal).then(
      () => startTransition(() => setPainted(true)),
      () => undefined,
    );
    return () => controller.abort();
  }, [painted]);
  // A webview takes its viewer when it first renders. If the person already left the page there is no
  // viewer, and its first reads would fail for good. It starts when they return instead.
  if (painted && !mounted && (!webview || visible || preview)) setMounted(true);
  // Keep mounted panels intact when resources, placements, or regions change.
  if (!mounted) return null;
  const content = <ViewContent binding={renderer} input={{ ...input, visible }} />;
  // Webviews keep their bridge connected and receive visibility inside their document.
  return webview ? content : <Activity mode={active || preview ? "visible" : "hidden"}>{content}</Activity>;
};
