import { ChatSkeleton } from "@pstdio/ui/chat-skeleton";
import { type ComponentProps, Suspense } from "react";
import { createLazyPanel } from "../lazy-panel";
import type { NativeChatView as ChatView } from "./native-chat-view";

const Conversation = createLazyPanel(async () => ({
  default: (await import("./native-chat-view")).NativeChatView,
}));

// The owner keeps the session and draft alive while the first view loads.
export const NativeChatView = (props: ComponentProps<typeof ChatView>) => (
  <Suspense fallback={<ChatSkeleton />}>
    <Conversation {...props} />
  </Suspense>
);
