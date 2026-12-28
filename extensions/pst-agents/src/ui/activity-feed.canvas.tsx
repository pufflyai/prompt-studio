import { useState } from "react";
import { type ActivityTurn, ActivityView } from "./activity-view";

export default { title: "Extensions/Supervisor/Reply position", fullscreen: true };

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
export function ReplyAboveChanges() {
  const [items, setItems] = useState(saved);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [sentKey, setSentKey] = useState<string>();
  return (
    <ActivityView
      t={t}
      enabled
      name="Supervisor"
      items={items}
      sessionActions={changes}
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
      }}
      onCancelUpcoming={() => undefined}
      onThread={() => undefined}
      onToggle={() => undefined}
      onAction={() => undefined}
    />
  );
}
