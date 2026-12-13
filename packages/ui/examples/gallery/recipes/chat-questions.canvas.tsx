import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import { Gallery } from "../gallery-frame";
import { ChatPanelAsyncQuestionsExamples } from "./chat/chat-panel-async-questions";
import { ChatPanelQuestionIdentityExamples } from "./chat/chat-panel-question-identity";
import { ChatPanelQuestionStreamExamples } from "./chat/chat-panel-question-stream";
import { ChatPanelQueuedEditExamples } from "./chat/chat-panel-queued-edit";
import { ChatQuestionNavigationExamples } from "./chat/chat-question-navigation";
import { ChatQuestionRegressionsExamples } from "./chat/chat-question-regressions";
import { QueuedConversationExamples } from "./chat/queued-conversation";
import { QueuedEditRecoveryExamples } from "./chat/queued-edit-recovery";
import { QueuedSubmissionExamples } from "./chat/queued-submission";

export default {
  title: "Design system/Recipes/Chat questions and queue",
  description: "Asked questions, interruptions, and queued follow-ups.",
} satisfies CanvasMeta;

export const AsyncQuestions = {
  render: () => <Gallery title="Async questions" example={ChatPanelAsyncQuestionsExamples} />,
  description: "Open a pending question to see the primary Send answer action beside Skip.",
} satisfies CanvasFrame;

export const QuestionIdentity = {
  render: () => <Gallery title="Question identity" example={ChatPanelQuestionIdentityExamples} />,
} satisfies CanvasFrame;

export const QuestionStream = {
  render: () => <Gallery title="Question stream" example={ChatPanelQuestionStreamExamples} />,
} satisfies CanvasFrame;

export const QuestionNavigation = {
  render: () => <Gallery title="Question navigation" example={ChatQuestionNavigationExamples} />,
} satisfies CanvasFrame;

export const QuestionInterruptions = {
  render: () => <Gallery title="Question interruptions" example={ChatQuestionRegressionsExamples} />,
} satisfies CanvasFrame;

export const QueuedFollowUpEdit = {
  name: "Queued follow-up edit",
  render: () => <Gallery title="Queued follow-up edit" example={ChatPanelQueuedEditExamples} />,
} satisfies CanvasFrame;

export const QueuedConversation = {
  render: () => <Gallery title="Queued conversation" example={QueuedConversationExamples} />,
} satisfies CanvasFrame;

export const QueuedEditRecovery = {
  render: () => <Gallery title="Queued edit recovery" example={QueuedEditRecoveryExamples} />,
} satisfies CanvasFrame;

export const QueuedSubmission = {
  render: () => <Gallery title="Queued submission" example={QueuedSubmissionExamples} />,
} satisfies CanvasFrame;
