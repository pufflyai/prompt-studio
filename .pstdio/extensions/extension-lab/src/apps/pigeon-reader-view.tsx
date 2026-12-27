import { l10n } from "@pstdio/sdk/extensions";
import { Action, defineComponentView, renderView } from "@pstdio/sdk/extensions/components";
import { pigeonThreadKind } from "../pigeon-refs";
import { filePresentation } from "../presentations";
import { examplesChanged } from "../state-events";
import { replyToPigeonMessage, togglePigeonArchive, togglePigeonStar, togglePigeonUnread } from "./pigeon-commands";
import { pigeonMessages } from "./pigeon-messages";
import { readPigeon } from "./pigeon-storage";

const message = defineComponentView({
  id: "pigeon-reader",
  title: l10n("views.pigeon-reader", "Message"),
  icon: "mail-open",
  presentation: filePresentation,
  source: {
    refreshEvents: [examplesChanged],
    load: async (ctx, { renderer }) => {
      const message = pigeonMessages(await readPigeon(ctx)).find((item) => item.id === renderer.resource?.id);
      if (!message) return { emptyState: { title: "Select a message to read it" } };
      const to = message.sent ? message.email : "Ari Park";
      return {
        fileName: "message.md",
        editable: false,
        content: [
          `# ${message.subject}`,
          `**${message.sender}** to ${to} · ${message.time}`,
          "---",
          ...message.body,
        ].join("\n\n"),
      };
    },
  },
});

/** The open message shows these as buttons and its inbox row offers them in the menu. */
const messageActions = (subject: "view" | typeof pigeonThreadKind) => (
  <>
    <Action subject={subject} command={replyToPigeonMessage.ref} icon="reply" />
    <Action
      subject={subject}
      command={togglePigeonStar.ref}
      icon="star"
      label={l10n("pigeon.star", "Star")}
      when={{ metadata: { starred: false } }}
    />
    <Action
      subject={subject}
      command={togglePigeonStar.ref}
      icon="star-off"
      label={l10n("pigeon.unstar", "Unstar")}
      when={{ metadata: { starred: true } }}
    />
    <Action
      subject={subject}
      command={togglePigeonArchive.ref}
      icon="archive"
      label={l10n("pigeon.archive", "Archive")}
      when={{ metadata: { archived: false, sent: false } }}
    />
    <Action
      subject={subject}
      command={togglePigeonArchive.ref}
      icon="archive-restore"
      label={l10n("pigeon.restore", "Restore to inbox")}
      when={{ metadata: { archived: true, sent: false } }}
    />
    <Action
      subject={subject}
      command={togglePigeonUnread.ref}
      icon="mail"
      label={l10n("pigeon.markUnread", "Mark unread")}
      when={{ metadata: { unread: false, sent: false } }}
    />
    <Action
      subject={subject}
      command={togglePigeonUnread.ref}
      icon="mail-open"
      label={l10n("pigeon.markRead", "Mark read")}
      when={{ metadata: { unread: true, sent: false } }}
    />
  </>
);

export const pigeonReaderView = renderView(message, (body) => (
  <>
    {messageActions("view")}
    {messageActions(pigeonThreadKind)}
    {body}
  </>
));
