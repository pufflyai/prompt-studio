import { createElement } from "react";
import i18n from "@/i18n";
import { dashboardWidgetIds } from "@/shared/app/widget-ids";
import type { WorkbenchModuleContext } from "@/workbench/public/index";
import { WORKBENCH_SETTINGS_WIDGET_ID } from "@/workbench/public/react";
import { ExtensionConnectionSettings } from "./components/extension-connection-settings";
import type { ConnectionDefinition } from "./data/use-extension-connections";

interface ConnectionRemovalInput {
  id: string;
  extension: { id: string; title: string };
  projectId: string;
  definitions: ConnectionDefinition[];
}

interface HeldRegistration {
  definitions: ConnectionDefinition[];
  dispose: () => void;
  /** Stops waiting to remove the page. */
  keep?: () => void;
}
const held = new WeakMap<WorkbenchModuleContext["settings"], Map<string, HeldRegistration>>();

/** Settings covers the details that opened it. Keep the page until they are back, so focus can return to Configure. */
const release = (ctx: Pick<WorkbenchModuleContext, "layout">, registration: HeldRegistration) => {
  const isOpen = (viewId: string) =>
    ctx.layout.getLayout().regions.overlay.widgets.some((widget) => widget.viewId === viewId);
  if (!isOpen(WORKBENCH_SETTINGS_WIDGET_ID)) return registration.dispose();
  const unsubscribe = ctx.layout.store.subscribe(() => {
    if (isOpen(WORKBENCH_SETTINGS_WIDGET_ID) || isOpen(dashboardWidgetIds.extensions)) return;
    registration.keep?.();
    registration.dispose();
  });
  registration.keep = () => {
    unsubscribe();
    registration.keep = undefined;
  };
};

/** A disabled extension registers no settings of its own, but its saved sign-ins must stay removable. */
export const registerConnectionRemoval = (
  ctx: Pick<WorkbenchModuleContext, "views" | "settings" | "layout">,
  input: ConnectionRemovalInput,
) => {
  const { id, extension, projectId, definitions } = input;
  const pages = held.get(ctx.settings) ?? new Map<string, HeldRegistration>();
  held.set(ctx.settings, pages);
  const existing = pages.get(id);
  existing?.keep?.();
  if (existing?.definitions === definitions) return { release: () => release(ctx, existing) };
  existing?.dispose();
  const title = i18n.t("projectSettings.extensionsPanel.connections.title", { ns: "projects" });
  const view = ctx.views.registerView({
    id,
    title,
    body: {
      kind: "react",
      render: () => createElement(ExtensionConnectionSettings, { projectId, definitions, removalOnly: true }),
    },
  });
  const panel = ctx.settings.registerPanel({
    id,
    title,
    extension,
    icon: "plug",
    section: "extensions",
    scope: "project",
    kind: "view",
    viewId: id,
  });
  const registration: HeldRegistration = {
    definitions,
    dispose() {
      pages.delete(id);
      panel.dispose();
      view.dispose();
    },
  };
  pages.set(id, registration);
  return { release: () => release(ctx, registration) };
};
