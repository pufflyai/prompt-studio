import { Button } from "@chakra-ui/react";
import { useState } from "react";
import {
  FollowAndReturn as FollowAndReturnPreview,
  FollowFromAllActivity as FollowFromAllActivityPreview,
} from "./activity-links.examples";
import { NewTurnWhileExpanded as NewTurnWhileExpandedPreview } from "./activity-refresh.examples";
import { SlowDelivery as SlowDeliveryPreview } from "./activity-send.examples";
import { type ActivityTurn, ActivityView } from "./activity-view";

export default { title: "Extensions/Supervisor/Activity", fullscreen: true };

const t = (_: string, fallback?: string, args?: Record<string, unknown>) =>
  (fallback ?? "").replace(/\{\{(\w+)\}\}/g, (_match, key: string) => String(args?.[key] ?? ""));

const at = (minute: number) => new Date(Date.UTC(2026, 0, 5, 9, minute)).toISOString();

const turn = (id: string, threadId: string, minute: number, started: number, markdown: string): ActivityTurn => ({
  id,
  threadId,
  threadCreatedAt: at(started),
  actor: { name: "You" },
  createdAt: at(minute),
  markdown,
  answer: { text: "Done.", truncated: false },
  actions: [],
  status: "completed",
  startsSession: id === threadId,
  canReply: true,
  canOpen: true,
  needsResolution: false,
});

const saved: ActivityTurn[] = [
  turn("plan", "plan", 1, 1, "Plan the next release."),
  turn("tickets", "tickets", 2, 2, "Create a ticket for every open task."),
];
const changes = Array.from({ length: 40 }, (_, index) => ({
  id: `change-${index}`,
  summary: `created PS-${index + 1}`,
  createdAt: at(3 + index),
}));

/** Reply to either conversation. Your message stays in view above the long list of Planner changes. */
export const ReplyAboveChanges = () => <Feed />;

/** The Planner changes load a second after you reply. Your message stays where it is. */
export const ChangesAfterReply = () => <Feed initial={[]} />;

/** The same when the first or the last change was already there. */
export const NewerChangesAfterReply = () => <Feed initial={changes.slice(0, 1)} />;
/** Here the reply is still being sent. */
export const OlderChangesAfterReply = () => <Feed initial={changes.slice(-1)} isSending />;

/** Some changes load after you reply. Choose Scroll to latest, then load more: the list follows them. */
export const ResumeAfterReply = () => <Feed initial={[]} next={changes.slice(0, 16)} />;

interface FeedProps {
  initial?: typeof changes;
  /** The changes that load after a reply. */
  next?: typeof changes;
  isSending?: boolean;
}

function Feed({ initial = changes, next = changes, isSending }: FeedProps) {
  const [loaded, setLoaded] = useState(initial);
  const [items, setItems] = useState(saved);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [thread, setThread] = useState<string>();
  const [sentKey, setSentKey] = useState<string>();
  return (
    <>
      {initial !== changes && (
        <Button position="fixed" top="sm" right="md" zIndex="3" size="xs" onClick={() => setThread("tickets")}>
          Open a conversation
        </Button>
      )}
      {next !== changes && (
        <Button position="fixed" top="3xl" right="md" zIndex="3" size="xs" onClick={() => setLoaded(changes)}>
          Load more changes
        </Button>
      )}
      <ActivityView
        t={t}
        enabled
        name="Supervisor"
        items={thread ? items.filter((item) => item.threadId === thread) : items}
        queryThread={thread}
        sessionActions={thread ? [] : loaded}
        sentKey={sentKey}
        upcoming={[]}
        drafts={drafts}
        files={{}}
        onFiles={() => undefined}
        onDraft={(value, key = "") => setDrafts((current) => ({ ...current, [key]: value }))}
        onSubmit={(value, key = "") => {
          const id = `sent-${items.length}`;
          const thread = items.find((item) => item.threadId === key);
          const started = thread ? new Date(thread.threadCreatedAt).getUTCMinutes() : 59;
          setItems([...items, { ...turn(id, key || id, 59, started, value), sendKey: id }]);
          setDrafts((current) => ({ ...current, [key]: "" }));
          setSentKey(id);
          // A delivered message is saved without the key it was sent with.
          if (!isSending)
            setTimeout(() => setItems((current) => current.map((item) => ({ ...item, sendKey: undefined }))), 500);
          setTimeout(() => setLoaded(next), 1000);
        }}
        onCancelUpcoming={() => undefined}
        onThread={setThread}
        onToggle={() => undefined}
        onAction={() => undefined}
      />
    </>
  );
}

export const FollowAndReturn = { name: "Follow and return", fullscreen: true, ...FollowAndReturnPreview };

export const FollowFromAllActivity = {
  name: "Follow from all activity",
  fullscreen: true,
  ...FollowFromAllActivityPreview,
};

export const NewTurnWhileExpanded = {
  name: "New turn while expanded",
  fullscreen: true,
  render: () => <NewTurnWhileExpandedPreview />,
};

export const SlowDelivery = { name: "Slow delivery", fullscreen: true, render: () => <SlowDeliveryPreview /> };
