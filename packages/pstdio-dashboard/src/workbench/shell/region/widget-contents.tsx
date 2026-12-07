import { Activity, type ReactNode, startTransition, useContext, useEffect, useState } from "react";
import type { WorkbenchPanelRenderInput, WorkbenchRendererRegistration } from "../../model";
import { afterPaint } from "../shared/after-paint";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { ViewActivityContext } from "../shared/view-activity-context";

interface WorkbenchWidgetContentsProps {
  input: WorkbenchPanelRenderInput;
  renderer: WorkbenchRendererRegistration;
  defer: boolean;
  webview?: boolean;
}

export const WorkbenchWidgetContents = (props: WorkbenchWidgetContentsProps) => {
  const { input, renderer, defer, webview } = props;
  const presenting = useContext(ViewActivityContext);
  const surfaceActive = useWorkbenchStore(input.workbench.activation.store, (state) => state.active);
  // A workbench can suspend a renderer without changing which view its slot presents.
  const active = presenting && surfaceActive;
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
  return webview ? content : <Activity mode={active ? "visible" : "hidden"}>{content}</Activity>;
};
