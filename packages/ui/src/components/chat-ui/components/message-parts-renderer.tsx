import { Box, Image, Spinner } from "@chakra-ui/react";
import { type ReactNode, useContext } from "react";
import { AlertMessage } from "@/components/primitives/alert";
import { ResourceBadge } from "@/components/primitives/resource-badge";
import { RichMessage } from "@/components/rich-text";
import {
  ChatImageSourcesContext,
  emptyChatImageSources,
  indexChatImageSources,
  useChatImageHistory,
} from "../links/chat-image-sources";
import type { ChatLinkProps } from "../links/chat-link";
import { ChatLinkProvider, useChatLinkHandler } from "../links/chat-link-context";
import { parseQuestionPrompt } from "../tool-rendering/question-prompt";
import { Response } from "./ai-response";
import { ChatQuestionBubble } from "./chat-question-bubble";
import type { AlertPart, ChatMessagePart, ErrorPart, FilePart, SessionMessage, ToolPart } from "./message-types";
import { isTimelineToolPart } from "./tool-invocation-parts";
import { ToolInvocationTimeline, type ToolInvocationTimelineProps } from "./tool-invocation-timeline";
import { getToolGroupActivity, ToolActivityContext } from "./working-activity";

type ToolInvocationTimelineComponent = (props: ToolInvocationTimelineProps) => ReactNode;

export interface MessagePartsProps extends ChatLinkProps {
  message: SessionMessage;
  streaming?: boolean;
  hideQuestionForms?: boolean;
  toolInvocationTimeline?: ToolInvocationTimelineComponent;
}

const filePartLabel = (part: FilePart) => part.filename ?? part.url.split("/").pop() ?? "attachment";

const imageExtensionPattern = /\.(avif|bmp|gif|jpe?g|png|svg|webp)$/i;

const isImageFilePart = (part: FilePart) =>
  part.mediaType?.startsWith("image/") || imageExtensionPattern.test(filePartLabel(part));

const filePartThumbnail = (part: FilePart) =>
  isImageFilePart(part) ? (
    <Image
      src={part.url}
      alt={`${filePartLabel(part)} preview thumbnail`}
      boxSize="18px"
      borderRadius="xs"
      objectFit="cover"
    />
  ) : undefined;

const openFilePart = (part: FilePart, linkHandler?: import("../links/chat-link").ChatLinkHandler) => {
  if (linkHandler) {
    void linkHandler.open({ source: part.url, origin: "reference" });
    return;
  }

  if (typeof window !== "undefined") {
    window.open(part.url, "_blank", "noopener,noreferrer");
  }
};

const getErrorMessage = (part: ErrorPart) => {
  if (part.message && part.message.trim().length > 0) {
    return part.message;
  }

  const { errorType } = part;
  switch (errorType) {
    case "timeout":
      return "Session timed out.";
    case "crash":
      return "Session crashed unexpectedly.";
    case "permission":
      return "Permission denied.";
    default:
      return "An error occurred.";
  }
};

const ALERT_COLOR_PALETTE: Record<AlertPart["status"], string> = {
  info: "blue",
  warning: "orange",
  error: "red",
  success: "green",
  loading: "blue",
};

const collectToolInvocations = (parts: ChatMessagePart[], startIndex: number) => {
  const invocations: ToolPart[] = [];
  let lookahead = startIndex;

  while (lookahead < parts.length) {
    const nextPart = parts[lookahead];
    if (!isTimelineToolPart(nextPart)) break;
    invocations.push(nextPart);
    lookahead += 1;
  }

  return { invocations, nextIndex: lookahead - 1 };
};

export function MessagePartsRenderer(props: MessagePartsProps) {
  const inherited = useChatLinkHandler();
  return (
    <ChatLinkProvider handler={props.linkHandler ?? inherited}>
      <MessagePartsContent {...props} />
    </ChatLinkProvider>
  );
}

function MessagePartsContent(props: MessagePartsProps) {
  const { message, streaming = false, hideQuestionForms = false, toolInvocationTimeline } = props;
  const linkHandler = useChatLinkHandler();
  const activity = useContext(ToolActivityContext);
  const imageHistory = useChatImageHistory();
  const localImages = indexChatImageSources([message], linkHandler);
  const RenderToolInvocationTimeline = toolInvocationTimeline ?? ToolInvocationTimeline;
  const parts = message.parts ?? [];
  const nodes: ReactNode[] = [];

  for (let partIndex = 0; partIndex < parts.length; partIndex += 1) {
    const part = parts[partIndex];
    const key = `${message.animationKey ?? message.id}-${partIndex}`;

    switch (part.type) {
      case "text":
        nodes.push(
          <ChatImageSourcesContext
            key={key}
            value={imageHistory.get(part) ?? localImages.get(part) ?? emptyChatImageSources}
          >
            <div>
              <Response streaming={streaming}>{part.text}</Response>
            </div>
          </ChatImageSourcesContext>,
        );
        break;
      case "reasoning":
        nodes.push(
          <Box
            key={key}
            padding="0"
            css={{
              "& .rich-text, & .rich-text *": {
                color: "fg.subtle !important",
                fontSize: ".75rem !important",
                fontWeight: "normal !important",
              },
            }}
          >
            <RichMessage defaultState={part.text} fullWidth />
          </Box>,
        );
        break;
      case "tool": {
        if (part.tool === "question" && parseQuestionPrompt(part.state?.input)) {
          nodes.push(<ChatQuestionBubble key={key} part={part} />);
          break;
        }
        const { invocations, nextIndex } = collectToolInvocations(parts, partIndex);
        partIndex = nextIndex;
        nodes.push(
          <Box key={key} width="full" pt="xs" data-chat-tool-invocations="">
            <RenderToolInvocationTimeline
              invocations={invocations}
              expansionKey={key}
              linkHandler={linkHandler}
              labeledBlocks
              hideQuestionForms={hideQuestionForms}
              activity={getToolGroupActivity(activity, message.animationKey, nextIndex === parts.length - 1)}
            />
          </Box>,
        );
        break;
      }
      case "file":
        nodes.push(
          <Box key={key} width="fit-content">
            <ResourceBadge
              fileName={filePartLabel(part)}
              size="sm"
              tone="neutral"
              icon={filePartThumbnail(part)}
              onSelect={() => openFilePart(part, linkHandler)}
            />
          </Box>,
        );
        break;
      case "error":
        nodes.push(
          <Box key={key} py="2" width="full">
            <AlertMessage
              width="full"
              dismissible={false}
              borderRadius="xs"
              status="error"
              colorPalette="red"
              title={getErrorMessage(part)}
              size="sm"
            />
          </Box>,
        );
        break;
      case "token_usage":
        break;
      case "alert":
        nodes.push(
          <Box key={key} width="full">
            <AlertMessage
              width={part.status === "error" ? "full" : undefined}
              dismissible={false}
              borderRadius="xs"
              status={part.status === "loading" ? "info" : part.status}
              colorPalette={ALERT_COLOR_PALETTE[part.status]}
              title={part.title}
              icon={part.status === "loading" ? <Spinner size="sm" /> : undefined}
              size="sm"
            >
              {part.message}
            </AlertMessage>
          </Box>,
        );
        break;
      default:
        nodes.push(null);
    }
  }

  return <>{nodes}</>;
}
