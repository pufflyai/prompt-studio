import { useState } from "react";
import type { MessageTurn } from "./activity-thread";
import { ActivityView } from "./activity-view";

export default {
  title: "Proposals/PS-1553 First and last messages",
  fullscreen: true,
  description:
    "Supervisor Activity without the JSON reply. Each run shows its first message, anything the agent posted while working, and its last message. Slack posts are mirrored with their channel.",
};

const t = (_: string, fallback?: string) => fallback?.replace("{{name}}", "Supervisor") ?? "";
const minutesAgo = (minutes: number) => Date.now() - minutes * 60000;

function threads(stage: "working" | "finished"): MessageTurn[] {
  const finished = stage === "finished";
  const turns: MessageTurn[] = [
    {
      id: "routine",
      threadId: "routine",
      isAutomated: true,
      actor: { name: "Supervisor" },
      createdAt: new Date(minutesAgo(14)).toISOString(),
      markdown: "",
      opening: {
        id: "routine-opening",
        createdAt: minutesAgo(14),
        text: "Checking the board. 3 tickets are ready and 2 sessions are free, so I'll start **PS-1540** and **PS-1544**, then look at the stalled PR #3160.",
      },
      posts: [
        {
          id: "routine-slack",
          createdAt: minutesAgo(9),
          sentTo: { kind: "slack", channel: "#eng-updates" },
          text: "**Should PR #3160 skip the visual review?** It only moves a button. I recommend merging it once it is green.",
        },
      ],
      answer: finished
        ? {
            createdAt: minutesAgo(2),
            truncated: false,
            text: "Started PS-1540 and PS-1544. Asked the owner of #3160 to rebase. I'll check again at 10:00.",
          }
        : null,
      actions: [
        {
          id: "move-1540",
          summary: "Moved PS-1540 from Todo to Active",
          createdAt: new Date(minutesAgo(12)).toISOString(),
        },
        {
          id: "move-1544",
          summary: "Moved PS-1544 from Todo to Active",
          createdAt: new Date(minutesAgo(11)).toISOString(),
        },
      ],
      status: finished ? "completed" : "running",
      startsSession: true,
      canReply: true,
      canOpen: true,
      needsResolution: false,
    },
    {
      id: "question",
      threadId: "question",
      actor: { name: "You" },
      createdAt: new Date(minutesAgo(6)).toISOString(),
      markdown: "Why is PS-1531 still open?",
      opening: {
        id: "question-opening",
        createdAt: minutesAgo(6),
        text: "I'll check the PS-1531 pull request and its CI run.",
      },
      answer: finished
        ? {
            createdAt: minutesAgo(1),
            truncated: false,
            text: "PS-1531 merged an hour ago, but the ticket was not moved. I moved it to Done.",
          }
        : null,
      actions: [],
      status: finished ? "completed" : "running",
      startsSession: true,
      canReply: true,
      canOpen: true,
      needsResolution: false,
    },
    {
      id: "single",
      threadId: "single",
      isAutomated: true,
      actor: { name: "Supervisor" },
      createdAt: new Date(minutesAgo(70)).toISOString(),
      markdown: "",
      answer: {
        createdAt: minutesAgo(68),
        truncated: false,
        text: "Nothing changed since the last check. 8 sessions are busy.",
      },
      actions: [],
      status: "completed",
      startsSession: true,
      canReply: true,
      canOpen: true,
      needsResolution: false,
    },
  ];
  return turns.sort((a, b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
}

export const Activity = {
  description:
    "Switch the stage to see a run while it works (first message and posts, then typing) and after it finishes (the last message below them). A run with one message shows it once.",
  args: { stage: "working" },
  controls: {
    stage: {
      type: "select",
      label: "Stage",
      options: [
        { value: "working", label: "Working" },
        { value: "finished", label: "Finished" },
      ],
    },
  },
  render: ({ stage }: { stage: "working" | "finished" }) => <Preview stage={stage} />,
};

function Preview({ stage }: { stage: "working" | "finished" }) {
  const [session, setSession] = useState<string>();
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const items = threads(stage);
  return (
    <ActivityView
      t={t}
      enabled
      name="Supervisor"
      queryThread={session}
      drafts={drafts}
      files={{}}
      onFiles={() => {}}
      upcoming={[]}
      onCancelUpcoming={() => {}}
      items={session ? items.filter((item) => item.threadId === session) : items}
      onDraft={(value, key = "") => setDrafts((current) => ({ ...current, [key]: value }))}
      onSubmit={() => {}}
      onToggle={() => {}}
      onThread={setSession}
      onAction={(_, id) => setSession(items.find((item) => item.id === id)?.threadId)}
    />
  );
}
