import { l10n } from "@pstdio/sdk/extensions";
import { ActionGroup, composeTabActions, NavigationAction } from "@pstdio/sdk/extensions/components";
export const noteTabActions = () =>
  composeTabActions(
    <ActionGroup id="notes">
      <NavigationAction
        id="create"
        label={l10n("commands.create", "New note")}
        icon="plus"
        action={{ kind: "command", target: { command: { kind: "command", id: "notes.create" } } }}
      />
    </ActionGroup>,
  );
