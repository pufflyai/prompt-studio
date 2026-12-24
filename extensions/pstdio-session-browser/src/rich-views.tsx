import type { ViewContribution, ViewRef } from "@pstdio/sdk/extensions";
import { l10n, workbenchResourceKinds } from "@pstdio/sdk/extensions";
import { Action, Panel, renderView } from "@pstdio/sdk/extensions/components";
import { askAgent } from "./ask-agent";
import { copySessionId } from "./copy-session-id";
import { copySessionNickname } from "./copy-session-nickname";
import { archive, remove, rename, stop } from "./navigation";

const active = ["in_progress", "awaiting_input", "queued"];

import { newInViewer, switchConversation } from "./navigation";
export const renderConversation = <V extends ViewContribution>(source: V, view: ViewRef) =>
  renderView(source, (body) => (
    <>
      <Action
        subject="view"
        label={l10n("commands.new", "New session")}
        icon="message-circle"
        command={newInViewer.ref}
      />
      <Action
        subject="view"
        label={l10n("commands.switch", "Switch session")}
        icon="search"
        command={switchConversation.ref}
      />
      <Action command={askAgent.ref} subject="selection" icon="sparkles" />
      <Action command={copySessionId.ref} subject={workbenchResourceKinds.session} icon="copy" />
      <Action command={copySessionNickname.ref} subject={workbenchResourceKinds.session} icon="copy" />
      <Action command={rename.ref} subject={workbenchResourceKinds.session} icon="pencil" />
      <Action command={archive.ref} subject={workbenchResourceKinds.session} icon="archive" />
      {[...active, "completed", "failed", "cancelled", "disconnected"].map((status) => (
        <Action
          key={status}
          command={remove.ref}
          subject={workbenchResourceKinds.session}
          icon="trash-2"
          when={{ metadata: { status } }}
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
          subject={workbenchResourceKinds.session}
          when={{ metadata: { status } }}
          {...(status === "in_progress"
            ? { icon: "pause", label: l10n("actions.interruptResponse", "Interrupt response") }
            : { icon: "square" })}
        />
      ))}
      <Panel id="session.resources" view={view} side="right" />
      {body}
    </>
  ));
