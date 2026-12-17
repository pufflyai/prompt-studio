// The workbench tracks sessions and resolves links before a conversation needs its editor.
export type { SessionMessage } from "./components/message-types";
export { applySessionMessagePatch } from "./data/session-message-patch";
export type { ChatLinkCandidate, ChatLinkHandler } from "./links/chat-link";
export { isGuessedChatLink, parseChatLink } from "./links/chat-link";
export { resolveActiveQuestionPrompt } from "./tool-rendering/question-prompt";
