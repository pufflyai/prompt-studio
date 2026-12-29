import { extendResourceKind, l10n, workbenchResourceKinds } from "@pstdio/sdk/extensions";
import { copySessionId } from "./copy-session-id";
import { copySessionNickname } from "./copy-session-nickname";
import { archive, remove, rename, stop } from "./navigation";

const active = ["in_progress", "awaiting_input", "queued"];

/** What a session offers in every menu where it appears. */
export const sessionActions = extendResourceKind({
  kind: workbenchResourceKinds.session,
  actions: [
    { command: copySessionId.ref, icon: "copy" },
    { command: copySessionNickname.ref, icon: "copy" },
    { command: rename.ref, icon: "pencil" },
    { command: archive.ref, icon: "archive" },
    ...active.map((status) => ({
      command: remove.ref,
      icon: "trash-2",
      when: { metadata: { status } },
      disabledWhen: { metadata: { status } },
      disabledReason: l10n("actions.stopBeforeDelete", "Stop active or queued work before deleting."),
    })),
    ...["completed", "failed", "cancelled", "disconnected"].map((status) => ({
      command: remove.ref,
      icon: "trash-2",
      when: { metadata: { status } },
    })),
    ...active.map((status) => ({
      command: stop.ref,
      when: { metadata: { status } },
      ...(status === "in_progress"
        ? { icon: "pause", label: l10n("actions.interruptResponse", "Interrupt response") }
        : { icon: "square" }),
    })),
  ],
});
