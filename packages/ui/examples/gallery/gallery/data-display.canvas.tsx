import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { ActivityExamples } from "./data-display/activity";
import { ChipExamples } from "./data-display/chip";
import { DocumentParticipantsExamples } from "./data-display/document-participants";
import { ImageViewerExamples } from "./data-display/image-viewer";
import { InfoCardExamples } from "./data-display/info-card";
import { IntegrationCardExamples } from "./data-display/integration-card";
import { ListRowExamples } from "./data-display/list-row";
import { ListRowActionMenuExamples } from "./data-display/list-row-action-menu";
import { ListRowFullWidthExamples } from "./data-display/list-row-full-width";
import { ListRowHoverContentExamples } from "./data-display/list-row-hover-content";
import { ResourceActivityExamples } from "./data-display/resource-activity";
import { ResourceActivityFeedExamples } from "./data-display/resource-activity-feed";
import { ResourceBadgeExamples } from "./data-display/resource-badge";
import { WorkspaceBadgeExamples } from "./data-display/workspace-badge";

export default {
  title: "Design system/Gallery/Data display",
  description: "Activity, badges, cards, chips, and list rows.",
} satisfies CanvasMeta;

export const Activity = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ActivityExamples} />,
} satisfies CanvasFrame;

export const ResourceActivity = {
  description:
    "Chronological discussion with centered comment input text and bottom-aligned controls for multiline drafts.",
  render: () => <Gallery title="Resource activity" example={ResourceActivityExamples} />,
} satisfies CanvasFrame;

export const ResourceActivityFeed = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ResourceActivityFeedExamples} />,
} satisfies CanvasFrame;

export const Chip = {
  render: () => <Gallery title="Chip" example={ChipExamples} />,
} satisfies CanvasFrame;

export const DocumentParticipants = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={DocumentParticipantsExamples} />,
} satisfies CanvasFrame;

export const ImageViewer = {
  description: "The shared image popover: no padding, one image or a carousel. Synthetic images only.",
  render: () => <Gallery title="Image viewer" example={ImageViewerExamples} />,
} satisfies CanvasFrame;

export const InfoCard = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={InfoCardExamples} />,
} satisfies CanvasFrame;

export const IntegrationCard = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={IntegrationCardExamples} />,
} satisfies CanvasFrame;

export const ResourceBadge = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={ResourceBadgeExamples} />,
} satisfies CanvasFrame;

export const WorkspaceBadge = {
  fullscreen: true,
  render: () => <Gallery fullscreen example={WorkspaceBadgeExamples} />,
} satisfies CanvasFrame;

export const ListRow = {
  description:
    "Reusable row item surface for lists, menus, trees, and dense navigation. Authoring rows compose startContent previews, actionsVisibility=always, pressed/disabled toggle actions, and expandOnClick=false for separate group expansion. Tree List / Outliner demonstrates controlled multiselection and keyboard reordering. Descriptions remain available to assistive technology. RULE: Subtitles/descriptions must add distinct context and never contain the same information as the title.",
  render: () => <Gallery title="List row" example={ListRowExamples} />,
} satisfies CanvasFrame;

export const ListRowActionMenus = {
  render: () => <Gallery title="List row action menus" example={ListRowActionMenuExamples} />,
} satisfies CanvasFrame;

export const ListRowFullWidth = {
  render: () => <Gallery title="List row full width" example={ListRowFullWidthExamples} />,
} satisfies CanvasFrame;

export const ListRowHoverContent = {
  render: () => <Gallery title="List row hover content" example={ListRowHoverContentExamples} />,
} satisfies CanvasFrame;
