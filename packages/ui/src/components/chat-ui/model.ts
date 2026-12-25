// Chat ownership and link resolution can run before the editor is mounted.
export type { SessionMessage } from "./components/message-types";
export { applySessionMessagePatch } from "./data/session-message-patch";
export type { ChatLinkCandidate, ChatLinkHandler } from "./links/chat-link";
export { isGuessedChatLink, parseChatLink } from "./links/chat-link";
