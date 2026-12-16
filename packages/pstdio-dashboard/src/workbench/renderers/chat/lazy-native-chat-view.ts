import { ChatSkeleton } from "@pstdio/ui/chat-skeleton";
import { loadWorkbenchView } from "../load-workbench-view";

const loadChat = async () => (await import("./native-chat-view")).NativeChatView;

// Static rendering never runs mount effects. Resolve the real host and composer before rendering there.
const server = import.meta.env?.SSR ?? typeof document === "undefined";
export const NativeChatView = server ? await loadChat() : loadWorkbenchView(loadChat, ChatSkeleton);
