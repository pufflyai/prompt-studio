import { contributionRefId } from "@pstdio/sdk/extensions";
import { text } from "pst-extensions/workbench";
import type { RegisterWorkbenchExtensionContributionsInput } from "../host/workbench-extension-host-types";
import { viewComposition } from "./view-content";

export const registerWorkbenchExtensionTabs = (input: RegisterWorkbenchExtensionContributionsInput) => {
  const registrations = input.metadata.views.flatMap((view) => {
    const { body } = view;
    if (body.kind !== "tabs") return [];
    return [
      input.workbench.views.registerView(
        {
          id: view.id,
          title: text(view.title, view.id),
          icon: view.icon,
          ...viewComposition(view),
          body: {
            kind: "tabs",
            default: body.default,
            tabs: body.tabs.map((tab) => ({
              id: tab.id,
              title: text(tab.title, tab.id),
              icon: tab.icon,
              viewId: contributionRefId(tab.view, view.extensionId),
            })),
          },
        },
        { ownerId: view.extensionId, source: "extension" },
      ),
    ];
  });
  return {
    dispose() {
      for (const registration of registrations) registration.dispose();
    },
  };
};
