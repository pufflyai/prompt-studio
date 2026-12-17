import type { BoxProps } from "@chakra-ui/react";
import { Box } from "@chakra-ui/react";
import { RichMessage } from "@/components/rich-text";
import { LiteralChatHtml } from "../../rich-text/shared/nodes/RawHtmlNode";
import type { ChatLinkProps } from "../links/chat-link";

export interface ChatRichContentProps extends Omit<BoxProps, "children">, ChatLinkProps {
  children: string;
  streaming?: boolean;
}

const ChatRichContent = (props: ChatRichContentProps) => {
  const { children, linkHandler, streaming, ...rest } = props;

  return (
    <Box data-chat-response {...rest}>
      <LiteralChatHtml value={true}>
        <RichMessage defaultState={children} linkHandler={linkHandler} streaming={streaming} fullWidth />
      </LiteralChatHtml>
    </Box>
  );
};

export const Response = ChatRichContent;
