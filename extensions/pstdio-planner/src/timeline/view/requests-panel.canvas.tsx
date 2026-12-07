import type { CanvasFrame, CanvasMeta } from "@pstdio/canvas";
import type { ReviewRequestView } from "../../data/review-request-types";
import type { PlanRow } from "../contracts";
import { ticketTarget } from "../planner";
import { MilestoneNeedsAttentionPreview } from "./milestone-requests.story-fixture";
import { RequestsPanel } from "./requests-panel";
import { AutoBuildPreview, CardNeedsAttentionPreview } from "./requests-panel.story-fixture";

const person = { type: "human" as const, id: "person", displayName: "User" };
const agent = { type: "agent" as const, id: "agent", displayName: "Agent" };
const context = { reason: null, workspaceId: null, attemptRevision: null, sessionId: null, relatedSessionId: null };
const task: ReviewRequestView = {
  id: "task",
  ticketId: "ticket",
  title: "Check the preview",
  instructions: "Open the preview and confirm its layout.",
  request: { kind: "task" },
  requestedAt: "2026-11-14T08:30:00.000Z",
  requestedBy: agent,
  context,
  state: "open",
  outcome: null,
  outcomeText: null,
};
const decision: ReviewRequestView = {
  ...task,
  id: "decision",
  title: "Choose the release scope",
  requestedAt: "2026-11-13T15:45:00.000Z",
  instructions: "Choose the scope and describe any limits.",
  request: {
    kind: "decision",
    questions: [
      {
        id: "scope",
        label: "Release scope",
        required: true,
        input: {
          kind: "single-choice",
          options: [
            { id: "preview", label: "Preview" },
            { id: "full", label: "Full release" },
          ],
        },
      },
      {
        id: "platforms",
        label: "Platforms",
        required: false,
        input: {
          kind: "multiple-choice",
          options: [
            { id: "mac", label: "macOS" },
            { id: "windows", label: "Windows" },
          ],
        },
      },
      { id: "limits", label: "Limits", required: true, input: { kind: "text" } },
    ],
  },
};
// A concise decision uses the existing Needs attention form and Chat UI question controls.
const proposalReview: ReviewRequestView = {
  ...task,
  id: "proposal-review",
  title: "PS-32 · Choose how tag filtering works",
  instructions: [
    "**Problem:** People need to narrow down a long list of notes by tag.",
    "**Solutions:** Filter by one tag (recommended), or combine several tags.",
    "**Downsides:** One tag cannot narrow the list as much. Combining tags adds controls to learn.",
  ].join("\n\n"),
  request: {
    kind: "decision",
    questions: [
      {
        id: "d1-filter",
        label: "How many tags can the sidebar filter by?",
        required: true,
        input: {
          kind: "single-choice",
          options: [
            { id: "one", label: "One tag at a time (recommended)" },
            { id: "many", label: "Several tags at once" },
          ],
        },
      },
    ],
  },
};
const handoff: ReviewRequestView = {
  ...task,
  id: "handoff",
  title: "PS-32_A1 revision 2 is approved.",
  instructions: "Select, merge, or otherwise handle the approved workspace.",
  request: {
    kind: "decision",
    questions: [{ id: "result", label: "Decision and completed action", required: true, input: { kind: "text" } }],
  },
  context: { ...context, reason: "approved-revision", workspaceId: "workspace", attemptRevision: 2 },
};
const answered: ReviewRequestView = {
  ...task,
  state: "answered",
  outcome: { kind: "answered", at: "2026-11-14T10:00:00.000Z", by: person, response: { confirmed: true } },
  outcomeText: "Completion confirmed",
};
const cancelled: ReviewRequestView = {
  ...decision,
  state: "cancelled",
  outcome: { kind: "cancelled", at: "2026-11-14T10:00:00.000Z", by: person, reason: "The release scope changed." },
  outcomeText: "Cancelled: The release scope changed.",
};
const answeredDecision: ReviewRequestView = {
  ...decision,
  state: "answered",
  outcome: {
    kind: "answered",
    at: "2026-11-14T10:00:00.000Z",
    by: person,
    response: { answers: { scope: "preview", platforms: ["mac"], limits: "Internal project first." } },
  },
  outcomeText: "Release scope: Preview\nPlatforms: macOS\nLimits: Internal project first.",
};
const row: PlanRow = {
  id: "ticket",
  shorthand: "PS-32",
  title: "Ship the preview",
  status: { id: "in-review", name: "In Review", icon: "eye", color: "orange" },
  state: "await-input",
  done: false,
  trackId: null,
  deadlineId: null,
  step: 1,
  ancestors: [],
  dependsOn: [],
  blocks: [],
  laterDependencies: [],
  flags: ["review-needed"],
  tagIds: [],
  requests: [],
  requestErrors: [],
  instructions: "",
  target: ticketTarget({ id: "ticket", shorthand: "PS-32", title: "Ship the preview" }),
};
const meta: CanvasMeta<typeof RequestsPanel> = {
  title: "Extensions/Project Planner/Needs attention",
  component: RequestsPanel,
  decorators: [
    (Story) => (
      <div style={{ width: "320px", padding: "var(--pstdio-space-xl)" }}>
        <Story />
      </div>
    ),
  ],
  args: { row, onAnswer: async () => {}, onOpenChat: async () => {} },
};
export default meta;
type Story = CanvasFrame<typeof RequestsPanel>;
export const NoRequests: Story = {
  id: "extensions-planner-needs-attention--no-requests",
  args: { row },
};
export const Task: Story = {
  id: "extensions-planner-needs-attention--task",
  args: { row: { ...row, requests: [task] } },
};
export const Decision: Story = {
  id: "extensions-planner-needs-attention--decision",
  args: { row: { ...row, requests: [decision] } },
};
export const EditableAnswer: Story = {
  id: "extensions-planner-needs-attention--editable-answer",
  args: { row: { ...row, requests: [answeredDecision] } },
};
export const UpdateError: Story = {
  id: "extensions-planner-needs-attention--update-error",
  args: {
    row: { ...row, requests: [answeredDecision] },
    onAnswer: async () => {
      throw new Error("Unable to save. Try again.");
    },
  },
};
export const ProposalReview: Story = {
  id: "extensions-planner-needs-attention--proposal-review",
  args: { row: { ...row, requests: [proposalReview] } },
};
export const AttemptHandoff: Story = {
  id: "extensions-planner-needs-attention--attempt-handoff",
  args: { row: { ...row, requests: [handoff] } },
};
export const OpenSiblingAfterAnswer: Story = {
  id: "extensions-planner-needs-attention--open-sibling-after-answer",
  args: { row: { ...row, requests: [answered, handoff] } },
};
export const Cancelled: Story = {
  id: "extensions-planner-needs-attention--cancelled",
  args: { row: { ...row, requests: [cancelled] } },
};
// Drafts stay in the form when the server refuses the answer.
export const SaveError: Story = {
  id: "extensions-planner-needs-attention--save-error",
  args: {
    row: { ...row, requests: [decision] },
    onAnswer: async () => {
      throw new Error("Limits is required.");
    },
  },
};
// A merge can finish the ticket before its approval request is answered.
export const CompleteTicket: Story = {
  id: "extensions-planner-needs-attention--complete-ticket",
  args: { row: { ...row, requests: [decision] } },
};
export const UnreadableRequest: Story = {
  id: "extensions-planner-needs-attention--unreadable-request",
  args: { row: { ...row, requestErrors: ["Request broken: Request title is required."] } },
};

export const AutoBuildPopover: Story = {
  name: "Auto Build requests",
  render: () => <AutoBuildPreview requests={[proposalReview, decision]} />,
};
export const AutoBuildSingleRequest: Story = {
  name: "Single request",
  render: () => <AutoBuildPreview requests={[proposalReview]} />,
};
export const AutoBuildEmptyLaterPage: Story = {
  name: "Earlier request after the later page empties",
  render: () => <AutoBuildPreview requests={[proposalReview]} initialRequestOffset={25} />,
};
export const AutoBuildSaveError: Story = {
  name: "Answer save error",
  render: () => <AutoBuildPreview requests={[proposalReview]} failSave />,
};
export const CardModal: Story = {
  name: "Card requests",
  render: () => <CardNeedsAttentionPreview row={{ ...row, requests: [proposalReview, decision] }} />,
};

export const ResolvedCard: Story = {
  name: "Card — inspect a saved decision",
  render: () => <CardNeedsAttentionPreview row={{ ...row, requests: [answeredDecision] }} />,
};

export const AutoBuildEmptySessions: Story = {
  name: "Empty sessions",
  render: () => <AutoBuildPreview requests={[proposalReview]} empty />,
};
export const AutoBuildPauseFailure: Story = {
  name: "Pause failure",
  render: () => <AutoBuildPreview requests={[]} failPause />,
};
export const AutoBuildWarning: Story = {
  name: "Warning",
  render: () => <AutoBuildPreview requests={[proposalReview, decision]} warning />,
};
export const MilestoneModal: Story = {
  name: "Milestone requests",
  render: () => (
    <MilestoneNeedsAttentionPreview
      rows={[
        { ...row, requests: [proposalReview] },
        {
          ...row,
          id: "importer",
          shorthand: "PS-33",
          title: "Import notes",
          requests: [{ ...decision, ticketId: "importer" }],
        },
      ]}
    />
  ),
};
