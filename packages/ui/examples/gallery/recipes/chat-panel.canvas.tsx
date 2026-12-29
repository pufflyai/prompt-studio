import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { ChatPanelExamples } from "./chat/chat-panel";
import { ChatPanelActivityExamples } from "./chat/chat-panel-activity";
import { ChatPanelAlertsExamples } from "./chat/chat-panel-alerts";
import { ChatPanelImagesExamples } from "./chat/chat-panel-images";
import { ChatPanelLinksExamples } from "./chat/chat-panel-links";
import { ChatPanelLongActivityExamples } from "./chat/chat-panel-long-activity";
import { ChatPanelMeasurementExamples } from "./chat/chat-panel-measurement";
import { ChatPanelPerformanceExamples } from "./chat/chat-panel-performance";
import { ChatPanelQuoteExamples } from "./chat/chat-panel-quote";
import { ChatPanelRenderingExamples } from "./chat/chat-panel-rendering";
import { ChatPanelResizeExamples } from "./chat/chat-panel-resize";
import { ChatPanelStreamingReadyExamples } from "./chat/chat-panel-streaming-ready";
import { ChatPanelWebLinksExamples } from "./chat/chat-panel-web-links";
import { ChatPanelWidthExamples } from "./chat/chat-panel-width";
import { ChatPanelWorkingIndicatorExamples } from "./chat/chat-panel-working-indicator";
import { ConversationBrowseExamples } from "./chat/conversation-browse";
import { WorkspaceHubExamples } from "./chat/workspace-hub";

export default {
  title: "Design system/Recipes/Chat panel",
  description: "The chat panel's layout, activity, alerts, links, sizing, and performance.",
} satisfies CanvasMeta;

export const Overview = {
  name: "Chat panel",
  render: () => <Gallery title="Chat panel" example={ChatPanelExamples} />,
} satisfies CanvasFrame;

export const ActivityLayout = {
  render: () => <Gallery title="Activity layout" example={ChatPanelActivityExamples} />,
} satisfies CanvasFrame;

export const Alerts = {
  render: () => <Gallery title="Alerts" example={ChatPanelAlertsExamples} />,
} satisfies CanvasFrame;

export const Images = {
  render: () => <Gallery title="Images" example={ChatPanelImagesExamples} />,
} satisfies CanvasFrame;

export const Links = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ChatPanelLinksExamples} />,
} satisfies CanvasFrame;

export const WebLinks = {
  render: () => <Gallery title="Web links" example={ChatPanelWebLinksExamples} />,
} satisfies CanvasFrame;

export const LongActivity = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ChatPanelLongActivityExamples} />,
} satisfies CanvasFrame;

export const Measurement = {
  render: () => <Gallery title="Measurement" example={ChatPanelMeasurementExamples} />,
} satisfies CanvasFrame;

export const Quote = {
  description: "Select text in a message and choose Quote to add it to the draft.",
  fullscreen: true,
  render: () => <Gallery fullscreen example={ChatPanelQuoteExamples} />,
} satisfies CanvasFrame;

export const Rendering = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ChatPanelRenderingExamples} />,
} satisfies CanvasFrame;

export const Resize = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ChatPanelResizeExamples} />,
} satisfies CanvasFrame;

export const StreamingReady = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ChatPanelStreamingReadyExamples} />,
} satisfies CanvasFrame;

export const Width = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ChatPanelWidthExamples} />,
} satisfies CanvasFrame;

export const WorkingIndicator = {
  render: () => <Gallery title="Working indicator" example={ChatPanelWorkingIndicatorExamples} />,
} satisfies CanvasFrame;

export const Performance = {
  description:
    "Performance benchmarks for ChatPanel mount, streaming, and session switching. Excluded from agent manifests.",
  fullscreen: true,
  render: () => <Gallery fullscreen example={ChatPanelPerformanceExamples} />,
} satisfies CanvasFrame;

export const ConversationBrowse = {
  render: () => <Gallery title="Conversation browse" example={ConversationBrowseExamples} />,
} satisfies CanvasFrame;

export const WorkspaceHub = {
  render: () => <Gallery title="Workspace hub" example={WorkspaceHubExamples} />,
} satisfies CanvasFrame;
