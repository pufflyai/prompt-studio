import { Activity, type ReactNode, startTransition, useContext, useEffect, useState } from "react";
import type { RegisteredWorkbenchView, WorkbenchPanelRenderInput, WorkbenchRendererRegistration } from "../../model";
import { afterPaint } from "../shared/after-paint";
import { ViewActivityContext, ViewPreviewContext } from "../shared/view-activity-context";

interface WorkbenchWidgetContentsProps {
  input: WorkbenchPanelRenderInput;
  renderer: WorkbenchRendererRegistration;
  defer: boolean;
  body?: RegisteredWorkbenchView["body"];
}

export const WorkbenchWidgetContents = (props: WorkbenchWidgetContentsProps) => {
  const { input, renderer, defer, body } = props;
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
  if (body?.kind === "webview" || renderer.id === "webview:bridge") return content;
  // Suspending the owner as well as its UI would release the last stream observer.
  if (body?.kind === "react" && body.managesActivity) return content;
  return <Activity mode={active || preview ? "visible" : "hidden"}>{content}</Activity>;
};
