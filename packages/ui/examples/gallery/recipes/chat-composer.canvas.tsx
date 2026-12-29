import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { AttachmentListExamples } from "./chat/attachment-list";
import { ChatInputExamples } from "./chat/chat-input";
import { ChatInputDelayedEnableExamples } from "./chat/chat-input-delayed-enable";
import { ChatInputSubmissionExamples } from "./chat/chat-input-submission";
import { ChatInputSuggestionExamples } from "./chat/chat-input-suggestion";
import { ChatPanelComposerFallbackExamples } from "./chat/chat-panel-composer-fallback";
import { ChatPanelDecisionExamples } from "./chat/chat-panel-decision";
import { ChatPanelSurfacesExamples } from "./chat/chat-panel-surfaces";
import { HarnessComposerControlsExamples } from "./chat/harness-composer-controls";
import { HarnessControlsExamples } from "./chat/harness-controls";
import { QuestionPromptControlsExamples } from "./chat/question-prompt-controls";

export default {
  title: "Design system/Recipes/Chat composer",
  description: "Writing, submitting, and controlling a chat turn.",
} satisfies CanvasMeta;

export const ChatInput = {
  render: () => <Gallery title="Chat input" example={ChatInputExamples} />,
} satisfies CanvasFrame;

export const DelayedEnable = {
  render: () => <Gallery title="Delayed enable" example={ChatInputDelayedEnableExamples} />,
} satisfies CanvasFrame;

export const FollowUpSubmission = {
  name: "Follow-up submission",
  render: () => <Gallery title="Follow-up submission" example={ChatInputSubmissionExamples} />,
} satisfies CanvasFrame;

export const SuggestedReply = {
  name: "Suggested reply",
  description: "A likely reply in the empty input. Space fills it in; it is never sent by itself.",
  render: () => <Gallery title="Suggested reply" example={ChatInputSuggestionExamples} />,
} satisfies CanvasFrame;

export const ComposerControls = {
  description: "Existing compact harness/model and inline settings toolbar, shared by native chat hosts.",
  render: () => <Gallery title="Composer controls" example={HarnessComposerControlsExamples} />,
} satisfies CanvasFrame;

export const ComposerSurfaces = {
  render: () => <Gallery title="Composer surfaces" example={ChatPanelSurfacesExamples} />,
} satisfies CanvasFrame;

export const ComposerFallback = {
  render: () => <Gallery title="Composer fallback" example={ChatPanelComposerFallbackExamples} />,
} satisfies CanvasFrame;

export const ComposerDecision = {
  render: () => <Gallery title="Composer decision" example={ChatPanelDecisionExamples} />,
} satisfies CanvasFrame;

export const HarnessControls = {
  render: () => <Gallery title="Harness controls" example={HarnessControlsExamples} />,
} satisfies CanvasFrame;

export const QuestionForm = {
  render: () => <Gallery title="Question form" example={QuestionPromptControlsExamples} />,
} satisfies CanvasFrame;

export const AttachmentList = {
  render: () => <Gallery title="Attachment list" example={AttachmentListExamples} />,
} satisfies CanvasFrame;
