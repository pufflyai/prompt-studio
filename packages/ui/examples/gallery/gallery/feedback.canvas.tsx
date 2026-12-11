import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { AlertExamples } from "./feedback/alert";
import { DropIndicatorExamples } from "./feedback/drop-indicator";
import { EmptyStateExamples } from "./feedback/empty-state";
import { LoadingStateExamples } from "./feedback/loading-state";
import { NotificationCenterExamples } from "./feedback/notification-center";
import { SessionIndicatorExamples } from "./feedback/session-indicator";

export default {
  title: "Design system/Gallery/Feedback",
  description: "Alerts, empty and loading states, indicators, and notifications.",
} satisfies CanvasMeta;

export const Alert = {
  description:
    "Titles and descriptions wrap and scroll within the alert. Alerts use at most half the viewport, capped at 24rem, and shrink inside constrained flex layouts. Error alerts include Copy error message, which copies the complete title and message. Recorded conversation errors use dismissible=false and the full message width. Extension webviews need clipboard.write. Place recovery controls in endElement for a wrapping bottom-right footer outside the scrolling content. Dismiss buttons align with the alert’s trailing content edge and the first title line. Both use compact ghost buttons with hover, focus, and pressed backgrounds tinted by the alert's semantic color.",
  fullscreen: true,
  render: () => <Gallery fullscreen example={AlertExamples} />,
} satisfies CanvasFrame;

export const DropIndicator = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={DropIndicatorExamples} />,
} satisfies CanvasFrame;

export const EmptyState = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={EmptyStateExamples} />,
} satisfies CanvasFrame;

export const LoadingState = {
  description:
    "Page, panel and dialog loading: the animated logo centered in an empty state, muted. Inline progress in rows and buttons keeps the small spinner.",
  fullscreen: true,
  render: () => <Gallery fullscreen example={LoadingStateExamples} />,
} satisfies CanvasFrame;

export const NotificationCenter = {
  render: () => <Gallery title="Notification center" example={NotificationCenterExamples} />,
} satisfies CanvasFrame;

export const SessionIndicator = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={SessionIndicatorExamples} />,
} satisfies CanvasFrame;
