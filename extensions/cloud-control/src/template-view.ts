import { definePage, l10n, workbenchModes } from "@pstdio/sdk/extensions";
import { defineComponentView } from "@pstdio/sdk/extensions/components";
import { catalogPageRef } from "./lab-navigation";
import { filePresentation } from "./presentations";
import { templateKind } from "./resources";
import { catalogFiles, templateDocument } from "./template-catalog";

export const templateFileView = defineComponentView({
  id: "template-file",
  title: l10n("cloud-workspaces.agent-template", "Agent template"),
  icon: "package",
  presentation: filePresentation,
  source: {
    async load(ctx, { renderer }) {
      const path = renderer.resource?.id;
      if (!path) return { emptyState: { title: "Choose a template" } };
      return { ...(await templateDocument(catalogFiles(ctx), path)), textRenderer: "monaco" as const };
    },
  },
});

export const templatePage = definePage({
  id: "template",
  title: l10n("cloud-workspaces.agent-template", "Agent template"),
  icon: "package",
  path: "cloud-control-template",
  mode: workbenchModes.project,
  parent: catalogPageRef,
  resource: { kinds: [templateKind.ref] },
  main: { kind: "view", view: templateFileView.ref, cardinality: "one" },
  slots: [],
});
