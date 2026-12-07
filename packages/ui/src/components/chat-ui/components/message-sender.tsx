import { Button } from "@ui-sdk/react/button";
import { ActivityAvatar } from "@/components/activity/activity-avatar";
import { Tooltip } from "@/components/primitives/tooltip";
import { useChatLinkHandler } from "../links/chat-link-context";
import type { SessionMessageSender } from "./message-types";
import "./chat-message-chrome.css";

export const hasVisibleMessageSender = (sender?: SessionMessageSender) =>
  Boolean(sender && (sender.type !== "user" || sender.id !== "local"));

export const MessageSender = (props: { sender?: SessionMessageSender }) => {
  const { sender } = props;
  const handler = useChatLinkHandler();
  const openSession = sender?.type === "session" ? handler?.openSession : undefined;
  if (!sender || !hasVisibleMessageSender(sender)) return null;
  const avatar = <ActivityAvatar actor={{ name: sender.name }} />;
  return (
    <Tooltip content={sender.name}>
      {openSession ? (
        <Button
          data-variant="ghost"
          data-size="2xs"
          aria-label={`Open session ${sender.name}`}
          className="pstdio-chat-message-sender"
          onClick={() => void openSession(sender.id)}
        >
          {avatar}
        </Button>
      ) : (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users can discover the sender tooltip.
        <span role="img" aria-label={`Message from ${sender.name}`} tabIndex={0} className="pstdio-chat-message-sender">
          {avatar}
        </span>
      )}
    </Tooltip>
  );
};
