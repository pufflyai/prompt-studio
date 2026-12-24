import { l10n } from "@pstdio/sdk/extensions";
import { Action, composeSurface, ResourceActions } from "@pstdio/sdk/extensions/components";
import { deleteResource, renameResource } from "./artifact-actions";
import { artifact } from "./resource-kinds";

export const surface = composeSurface(
  <ResourceActions resource={artifact.ref} id="actions" placement="context-menu" access="owner">
    <Action
      command={renameResource.ref}
      placement="first"
      label={l10n("reader.rename", "Rename artifact…")}
      icon="pencil"
    />
    <Action command={deleteResource.ref} label={l10n("reader.delete", "Delete artifact…")} icon="trash" />
  </ResourceActions>,
);
