import type { TreeAction as Command } from "@pstdio/sdk/extensions";
import { composeTreeActions, TreeAction } from "@pstdio/sdk/extensions/components";
export const noteRowActions = (...actions: Command[]) =>
  composeTreeActions(actions.map((action) => <TreeAction key={action.id} {...action} />));
