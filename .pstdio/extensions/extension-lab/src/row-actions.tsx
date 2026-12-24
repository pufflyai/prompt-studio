import { l10n, params } from "@pstdio/sdk/extensions";
import { composeTreeActions, TreeAction } from "@pstdio/sdk/extensions/components";
import { updateScribblePageCommand } from "./scribble-commands";
export const scribbleRowActions = (id: string, title: string) =>
  composeTreeActions(
    <TreeAction
      id="rename"
      label={l10n("scribble.renamePage", "Rename note")}
      icon="pencil"
      command={updateScribblePageCommand.ref}
      params={{ id }}
      input={{
        title: params.text({ required: true, label: l10n("scribble.pageName", "Note name"), defaultValue: title }),
      }}
      submitLabel="Rename"
    />,
  );
