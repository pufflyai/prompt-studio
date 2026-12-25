import { installPrismGlobal, LoadingState } from "@pstdio/ui";
import { type ComponentProps, lazy, Suspense } from "react";
import type { NativeChatView as ChatView } from "./native-chat-view";

// Register chat commands and session ownership at startup. A restored chat
// mounts the same presentation as an explicitly opened conversation.
const Chat = lazy(async () => {
  await installPrismGlobal();
  return { default: (await import("./native-chat-view")).NativeChatView };
});

export const NativeChatView = (props: ComponentProps<typeof ChatView>) => (
  <Suspense fallback={<LoadingState />}>
    <Chat {...props} />
  </Suspense>
);
