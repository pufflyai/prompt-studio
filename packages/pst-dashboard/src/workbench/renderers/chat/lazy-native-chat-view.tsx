import { ChatSkeleton } from "@pstdio/ui/chat-skeleton";
import { type ComponentProps, lazy, Suspense } from "react";
import type { NativeChatView as ChatView } from "./native-chat-view";

const Conversation = lazy(() =>
  import("./native-chat-view").then(({ NativeChatView }) => ({ default: NativeChatView })),
);

// The owner keeps the session and draft alive while the first view loads.
export const NativeChatView = (props: ComponentProps<typeof ChatView>) => (
  <Suspense fallback={<ChatSkeleton />}>
    <Conversation {...props} />
  </Suspense>
);
