import type { ViewRef } from "@pstdio/sdk/extensions";
import { editorSlots, l10n, sessionSlots, workbenchResourceKinds } from "@pstdio/sdk/extensions";
import { Action, composeSurface, ViewPanel } from "@pstdio/sdk/extensions/components";
import { askAgent } from "./ask-agent";
import { copySessionId } from "./copy-session-id";
import { copySessionNickname } from "./copy-session-nickname";
import { archive, remove, rename, stop } from "./navigation";

const active = ["in_progress", "awaiting_input", "queued"];

export const createSurface = (owner: ViewRef, view: ViewRef) =>
  composeSurface(
    <>
      <Action command={askAgent.ref} slot={editorSlots.selection} icon="sparkles" />
      <Action command={copySessionId.ref} slot={sessionSlots.headerOverflow} group="session" icon="copy" />
      <Action command={copySessionNickname.ref} slot={sessionSlots.headerOverflow} group="session" icon="copy" />
      <Action command={rename.ref} slot={sessionSlots.headerOverflow} group="session" icon="pencil" />
      <Action command={archive.ref} slot={sessionSlots.headerOverflow} group="session" icon="archive" />
      {[...active, "completed", "failed", "cancelled", "disconnected"].map((status) => (
        <Action
          key={status}
          command={remove.ref}
          slot={sessionSlots.headerOverflow}
          group="session"
          icon="trash-2"
          when={{ resourceType: [workbenchResourceKinds.session], metadata: { status } }}
          {...(active.includes(status)
            ? {
                disabledWhen: { metadata: { status } },
                disabledReason: l10n("actions.stopBeforeDelete", "Stop active or queued work before deleting."),
              }
            : {})}
        />
      ))}
      {active.map((status) => (
        <Action
          key={status}
          command={stop.ref}
          slot={sessionSlots.headerPrimary}
          when={{ metadata: { status } }}
          {...(status === "in_progress"
            ? { icon: "pause", label: l10n("actions.interruptResponse", "Interrupt response") }
            : { icon: "square" })}
        />
      ))}
      <ViewPanel id="session.resources" owner={owner} view={view} side="right" />
    </>,
  );
