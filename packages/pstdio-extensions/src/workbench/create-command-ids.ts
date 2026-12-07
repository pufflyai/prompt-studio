import type { WorkbenchExtensionMetadata } from "@pstdio/sdk/api";
import { commandRefId, type NavigationTarget, type ViewContribution } from "@pstdio/sdk/extensions";

interface CreateCommandContributions {
  views?: readonly {
    extensionId: string;
    body: WorkbenchExtensionMetadata["views"][number]["body"] | ViewContribution["body"];
  }[];
  keybindings?: readonly { extensionId: string; layer?: string; action: NavigationTarget }[];
}

export const declaredCreateCommandIds = ({ views = [], keybindings = [] }: CreateCommandContributions) =>
  new Set([
    ...views.flatMap(({ body, extensionId }) =>
      (body.kind === "kanban" || body.kind === "resourceList") && body.createRow
        ? [commandRefId(body.createRow.command, extensionId)]
        : [],
    ),
    ...keybindings.flatMap(({ action, extensionId, layer }) =>
      layer === "create" && action.kind === "command" ? [commandRefId(action.target.command, extensionId)] : [],
    ),
  ]);
