import { pigeonThreads } from "./pigeon-data";
import { pigeonStore } from "./pigeon-state";

type MailState = ReturnType<typeof pigeonStore.getState>;

export const pigeonFolders = [
  { label: "Inbox", icon: "Inbox" },
  { label: "Starred", icon: "Star" },
  { label: "Sent", icon: "Send" },
  { label: "Archive", icon: "Archive" },
];

export const pigeonMessages = (state: MailState) => [
  ...pigeonThreads.map((thread) => ({
    ...thread,
    unread: thread.unread && !state.readIds.includes(thread.id),
    email: `${thread.sender.toLowerCase().replaceAll(" ", ".")}@example.com`,
    sent: false,
  })),
  ...state.sent.map((message) => ({
    id: message.id,
    sender: "Ari Park",
    subject: message.subject,
    preview: message.body,
    body: message.body.split(/\n\s*\n/),
    time: "Now",
    unread: false,
    starred: false,
    email: message.to,
    sent: true,
  })),
];

export const pigeonFolderMessages = (state: MailState, folder = state.folder) =>
  pigeonMessages(state).filter((thread) => {
    if (folder === "Starred") return state.starredIds.includes(thread.id);
    if (folder === "Archive") return state.archivedIds.includes(thread.id);
    return thread.sent === (folder === "Sent") && !state.archivedIds.includes(thread.id);
  });

export const visiblePigeonMessages = (state: MailState) => {
  const query = state.query.trim().toLowerCase();
  return pigeonFolderMessages(state).filter((thread) =>
    `${thread.sender} ${thread.email} ${thread.subject} ${thread.preview}`.toLowerCase().includes(query),
  );
};

export const togglePigeonStar = (id: string) =>
  pigeonStore.setState((state) => ({
    ...state,
    starredIds: state.starredIds.includes(id)
      ? state.starredIds.filter((value) => value !== id)
      : [...state.starredIds, id],
  }));
