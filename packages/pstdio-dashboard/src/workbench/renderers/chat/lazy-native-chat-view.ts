import { ChatSkeleton } from "@pstdio/ui/chat-skeleton";
import { loadWorkbenchView } from "../load-workbench-view";

export const NativeChatView = loadWorkbenchView(
  async () => (await import("./native-chat-view")).NativeChatView,
  ChatSkeleton,
);
