import { createElement } from "react";
import i18n from "@/i18n";
import type { WorkbenchModuleContext } from "@/workbench/public/index";
import { ExtensionConnectionsCard } from "./components/extension-connections-card";
import type { ConnectionDefinition } from "./data/use-extension-connections";

export const registerConnectionSettings = (
  ctx: Pick<WorkbenchModuleContext, "views" | "settings">,
  input: {
    id: string;
    extension: { id: string; title: string };
    projectId: string;
    definitions: ConnectionDefinition[];
    removalOnly?: boolean;
  },
) => {
  const { id, extension, projectId, definitions, removalOnly } = input;
  const title = i18n.t("projects:projectSettings.extensionsPanel.connections.title");
  const view = ctx.views.registerView({
    id,
    title,
    body: {
      kind: "react",
      render: () => createElement(ExtensionConnectionsCard, { projectId, definitions, removalOnly }),
    },
  });
  const panel = ctx.settings.registerPanel({
    id,
    title,
    extension,
    section: "extensions",
    scope: "project",
    kind: "view",
    viewId: id,
  });
  return {
    dispose() {
      panel.dispose();
      view.dispose();
    },
  };
};
