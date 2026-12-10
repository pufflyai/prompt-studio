import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { AiConversationExamples } from "./chat/ai-conversation";
import { AiMessageExamples } from "./chat/ai-message";
import { AiResponseExamples } from "./chat/ai-response";
import { ChatMessageActionsExamples } from "./chat/chat-message-actions";
import { ChatMessageSurfacesExamples } from "./chat/chat-message-surfaces";
import { CollapsedUserMessageExamples } from "./chat/collapsed-user-message";
import { DataTableNodeExamples } from "./chat/data-table-node";
import { MessagePartsRendererExamples } from "./chat/message-parts-renderer";
import { ModelSwapSeparatorExamples } from "./chat/model-swap-separator";
import { RichMessageExamples } from "./chat/rich-message";
import { RichMessageEditingExamples } from "./chat/rich-message-editing";
import { TimelineExamples } from "./chat/timeline";
import { ToolInvocationTimelineExamples } from "./chat/tool-invocation-timeline";

export default {
  title: "Design system/Recipes/Chat messages",
  description: "Messages, message parts, actions, timelines, and rich content.",
} satisfies CanvasMeta;

export const AiConversation = {
  name: "AI conversation",
  render: () => <Gallery title="AI conversation" example={AiConversationExamples} />,
} satisfies CanvasFrame;

export const AiMessage = {
  name: "AI message",
  render: () => <Gallery title="AI message" example={AiMessageExamples} />,
} satisfies CanvasFrame;

export const AiResponse = {
  name: "AI response",
  render: () => <Gallery title="AI response" example={AiResponseExamples} />,
} satisfies CanvasFrame;

export const MessageActions = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ChatMessageActionsExamples} />,
} satisfies CanvasFrame;

export const MessageSurfaces = {
  render: () => <Gallery title="Message surfaces" example={ChatMessageSurfacesExamples} />,
} satisfies CanvasFrame;

export const MessageSurfacesSolarizedLight = {
  name: "Message surfaces · Solarized Light (VS Code colors)",
  defaultTheme: "vscode-solarized-light",
  render: () => (
    <Gallery title="Message surfaces · Solarized Light (VS Code colors)" example={ChatMessageSurfacesExamples} />
  ),
} satisfies CanvasFrame;

export const MessageSurfacesDracula = {
  name: "Message surfaces · Dracula (VS Code colors)",
  defaultTheme: "vscode-dracula",
  render: () => <Gallery title="Message surfaces · Dracula (VS Code colors)" example={ChatMessageSurfacesExamples} />,
} satisfies CanvasFrame;

export const MessageSurfacesMonokai = {
  name: "Message surfaces · Monokai (VS Code colors)",
  defaultTheme: "vscode-monokai",
  render: () => <Gallery title="Message surfaces · Monokai (VS Code colors)" example={ChatMessageSurfacesExamples} />,
} satisfies CanvasFrame;

export const MessageParts = {
  render: () => <Gallery title="Message parts" example={MessagePartsRendererExamples} />,
} satisfies CanvasFrame;

export const CollapsedUserMessage = {
  render: () => <Gallery title="Collapsed user message" example={CollapsedUserMessageExamples} />,
} satisfies CanvasFrame;

export const ModelSwapSeparator = {
  render: () => <Gallery title="Model swap separator" example={ModelSwapSeparatorExamples} />,
} satisfies CanvasFrame;

export const Timeline = {
  render: () => <Gallery title="Timeline" example={TimelineExamples} />,
} satisfies CanvasFrame;

export const ToolInvocationTimeline = {
  render: () => <Gallery title="Tool invocation timeline" example={ToolInvocationTimelineExamples} />,
} satisfies CanvasFrame;

export const RichMessage = {
  render: () => <Gallery title="Rich message" example={RichMessageExamples} />,
} satisfies CanvasFrame;

export const RichMessageEditing = {
  render: () => <Gallery title="Rich message editing" example={RichMessageEditingExamples} />,
} satisfies CanvasFrame;

export const DataTableNode = {
  description:
    "Chat tables wrap cells and hide row numbers by default. Display settings can change wrapping for each table independently.",
  render: () => <Gallery title="Data table node" example={DataTableNodeExamples} />,
} satisfies CanvasFrame;
