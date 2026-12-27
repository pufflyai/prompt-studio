import type { exampleDefaults } from "../state-defaults";
import { pigeonThreads } from "./pigeon-data";

export type PigeonState = typeof exampleDefaults.pigeon;

export const pigeonFolders = [
  { label: "Inbox", icon: "inbox" },
  { label: "Starred", icon: "star" },
  { label: "Sent", icon: "send" },
  { label: "Archive", icon: "archive" },
];

export const pigeonMessages = (state: PigeonState) =>
  [
    ...pigeonThreads.map((thread) => ({
      ...thread,
      unread: state.unreadIds.includes(thread.id) || (!!thread.unread && !state.readIds.includes(thread.id)),
      email: `${thread.sender
        .toLowerCase()
        .match(/[a-z]+/g)!
        .join(".")}@example.com`,
      sent: false,
    })),
    ...state.sent.map((message) => ({
      id: message.id,
      sender: "Ari Park",
      subject: message.subject,
      preview: message.body.replace(/\s+/g, " ").slice(0, 120),
      body: message.body.split(/\n\s*\n/),
      time: "Now",
      unread: false,
      email: message.to,
      sent: true,
    })),
  ].map((message) => ({
    ...message,
    starred: state.starredIds.includes(message.id),
    archived: state.archivedIds.includes(message.id),
  }));

export type PigeonMessage = ReturnType<typeof pigeonMessages>[number];

export const pigeonFolderMessages = (state: PigeonState, folder = state.folder) =>
  pigeonMessages(state).filter((message) => {
    if (folder === "Starred") return message.starred;
    if (folder === "Archive") return message.archived;
    return message.sent === (folder === "Sent") && !message.archived;
  });

export const pigeonUnreadCount = (state: PigeonState, folder = "Inbox") =>
  pigeonFolderMessages(state, folder).filter((message) => message.unread).length;
