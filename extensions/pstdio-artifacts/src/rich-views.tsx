import type { ViewContribution } from "@pstdio/sdk/extensions";
import { l10n } from "@pstdio/sdk/extensions";
import { Action, renderView } from "@pstdio/sdk/extensions/components";
import { deleteResource, renameResource } from "./artifact-actions";
import { artifact } from "./resource-kinds";

export const renderArtifact = <V extends ViewContribution>(source: V) =>
  renderView(source, (body) => (
    <>
      <Action
        subject={artifact.ref}
        command={renameResource.ref}
        label={l10n("reader.rename", "Rename artifact…")}
        icon="pencil"
      />
      <Action
        subject={artifact.ref}
        command={deleteResource.ref}
        label={l10n("reader.delete", "Delete artifact…")}
        icon="trash"
      />
      {body}
    </>
  ));
