import type { ComponentPropsWithRef } from "react";
import { RichMessage } from "@/components/rich-text";
import type { ChatLinkProps } from "../links/chat-link";

export interface ChatRichContentProps extends Omit<ComponentPropsWithRef<"div">, "children">, ChatLinkProps {
  children: string;
  streaming?: boolean;
}

const ChatRichContent = (props: ChatRichContentProps) => {
  const { children, linkHandler, streaming, ...rest } = props;

  return (
    <div data-chat-response {...rest}>
      <RichMessage defaultState={children} linkHandler={linkHandler} streaming={streaming} fullWidth />
    </div>
  );
};

export const Response = ChatRichContent;
