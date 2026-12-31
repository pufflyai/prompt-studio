import { Box, Button, Stack, Text } from "@chakra-ui/react";
import { accountEvents } from "@pstdio/sdk/extensions";
import { MarkdownEditor } from "@pstdio/ui/rich-text";
import { useState } from "react";
import type { LinkedResource } from "../activity-resources";
import { agentsChanged } from "../events";
import { supervisorInstructions } from "../supervisor-defaults";
import { type ActivityTurn, ActivityView } from "./activity-view";
import { PreviewHeader } from "./instructions-preview";
import { RoutineSettings } from "./routine-settings";
import { SettingsView } from "./settings-view";
import type { Client } from "./shared";
import { PreviewMemories, usePreviewRoutines } from "./supervisor-preview";

export default { title: "Extensions/Supervisor/Overview", fullscreen: true };

const longReply = [
  "I checked every open pull request.",
  ...Array.from(
    { length: 24 },
    (_, index) =>
      `- **Pull request ${index + 1}** passed its checks. The author answered the review comments, and nothing else is waiting on it.`,
  ),
  "",
  "**All 24 can merge today.**",
].join("\n");

const t = (_: string, fallback?: string, args?: Record<string, unknown>) =>
  (fallback ?? "").replace(/\{\{(\w+)\}\}/g, (_match, key: string) => String(args?.[key] ?? ""));

export const Activity = {
  description: "Show the four additional messages in the long conversation, then collapse it from the header.",
  args: { loading: false },
  controls: { loading: { type: "boolean", label: "Loading activity" } },
  render: ActivityPreview,
};

const linkedResource = (type: string, id: string, label: string, icon: string): LinkedResource => ({
  id: `${type}/${id}`,
  type,
  label,
  icon,
  target: { kind: "page", page: { kind: "page", id: type }, resource: { type, id, label } },
});
const linkedResources = new Map([
  ["routine", [linkedResource("ticket", "148", "PS-148 Keep list icons on one row", "ticket")]],
  [
    "first",
    [
      linkedResource("ticket", "148", "PS-148 Keep list icons on one row", "ticket"),
      linkedResource("session", "dashboard", "Fix icons in narrow lists", "message-circle"),
      linkedResource("preview", "run", "Narrow ticket list", "monitor"),
    ],
  ],
]);

function ActivityPreview({ loading }: { loading: boolean }) {
  const [files, setFiles] = useState<Record<string, File[]>>({});
  const [sentKey, setSentKey] = useState<string>();
  const [enabled, setEnabled] = useState(true);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [thread, setThread] = useState<string>();
  const [session, setSession] = useState<string>();
  const [resource, setResource] = useState<LinkedResource>();
  const routines = usePreviewRoutines(t, enabled);
  const [items, setItems] = useState<ActivityTurn[]>(() => [
    ...[
      "I assigned PS-148 to the dashboard agent.",
      "The dashboard agent opened a pull request. Checks are running.",
    ].map((text, index) => ({
      id: index ? "routine-follow-up" : "routine",
      threadId: "routine",
      threadCreatedAt: new Date(Date.now() - 8 * 3600000).toISOString(),
      isAutomated: true,
      actor: { name: "Supervisor" },
      createdAt: new Date(Date.now() - (8 - index * 4) * 3600000).toISOString(),
      markdown: "",
      answer: { text, createdAt: Date.now() - (8 - index * 4) * 3600000, truncated: false },
      actions: index
        ? [
            {
              id: "tags",
              summary: "Updated PS-148 · Tags",
              createdAt: new Date(Date.now() - 90 * 60000).toISOString(),
            },
            {
              id: "priority",
              summary: "Updated PS-148 · Priority",
              createdAt: new Date(Date.now() - 85 * 60000).toISOString(),
            },
          ]
        : [],
      status: "completed" as const,
      startsSession: !index,
      canReply: true,
      canOpen: true,
      needsResolution: false,
    })),
    {
      id: "first",
      threadId: "first",
      threadCreatedAt: new Date(Date.now() - 24 * 60000).toISOString(),
      actor: { name: "You" },
      createdAt: new Date(Date.now() - 24 * 60000).toISOString(),
      markdown: "Review the open tickets and pick the next issue.",
      opening: { id: "start", text: "I’ll check the queue." },
      posts: ["Three issues are ready.", "One affects the dashboard.", "I found a reproduction."].map(
        (text, index) => ({ id: String(index), text, sentTo: { kind: "activity" as const } }),
      ),
      answer: {
        createdAt: Date.now() - 23 * 60000,
        text: "**PS-148** was the next priority. I moved it to Active and linked the investigation notes.",
        truncated: false,
      },
      actions: [
        {
          id: "move",
          summary: "Moved PS-148 from Todo to Active",
          createdAt: new Date(Date.now() - 24 * 60000).toISOString(),
        },
      ],
      status: "completed",
      startsSession: true,
      canReply: true,
      canOpen: true,
      needsResolution: false,
    },
    {
      id: "follow-up",
      threadId: "first",
      threadCreatedAt: new Date(Date.now() - 24 * 60000).toISOString(),
      actor: { name: "You" },
      createdAt: new Date(Date.now() - 9 * 60000).toISOString(),
      markdown: "What happens when the ticket list is narrow?",
      answer: {
        text: "The status and priority icons wrap below the title. I asked the dashboard agent to keep the icons on one row and make the full title available on hover and keyboard focus.",
        createdAt: Date.now() - 8 * 60000,
        truncated: false,
      },
      actions: [],
      status: "completed",
      startsSession: false,
      canReply: true,
      canOpen: true,
      needsResolution: false,
    },
  ]);

  const visible = loading ? [] : items;
  const feed = (
    <ActivityView
      t={t}
      loading={loading}
      busy={loading}
      enabled={enabled}
      name="Supervisor"
      queryThread={thread}
      drafts={drafts}
      sentKey={sentKey}
      files={files}
      onFiles={(list, key = "") => setFiles((current) => ({ ...current, [key]: list }))}
      upcoming={loading ? [] : routines.actions}
      onCancelUpcoming={(action) => routines.cancel(action.id)}
      items={thread ? visible.filter((item) => item.threadId === thread) : visible}
      onDraft={(value, key = "") => setDrafts((current) => ({ ...current, [key]: value }))}
      onSubmit={(prompt, threadId) => {
        if (!enabled) return;
        const id = crypto.randomUUID();
        setSentKey(id);
        setItems((current) => [
          ...current.map((item) =>
            item.threadId === threadId && item.status === "running" ? { ...item, status: "completed" } : item,
          ),
          {
            id,
            sendKey: id,
            threadId: threadId ?? id,
            threadCreatedAt:
              current.find((item) => item.threadId === threadId)?.threadCreatedAt ?? new Date().toISOString(),
            actor: { name: "You" },
            markdown: prompt || "Files attached.",
            attachments: files[threadId ?? ""],
            createdAt: new Date().toISOString(),
            status: "running",
            answer: null,
            actions: [],
            startsSession: !threadId,
            canOpen: true,
            canReply: true,
            needsResolution: false,
          },
        ]);
        setFiles((current) => ({ ...current, [threadId ?? ""]: [] }));
        setDrafts((current) => ({ ...current, [threadId ?? ""]: "" }));
      }}
      onToggle={setEnabled}
      onThread={setThread}
      onAction={(_, id) => {
        setResource(undefined);
        setSession(items.find((item) => item.id === id)?.threadId);
      }}
      resources={linkedResources}
      onResource={(selected) => {
        setSession(undefined);
        setResource(selected);
      }}
    />
  );
  return (
    <Stack direction="row" gap="0" minW="0" h="100dvh">
      <Box flex="1" minW="0">
        {feed}
      </Box>
      {resource && (
        <Stack as="aside" w="40%" borderLeftWidth="1px" p="md">
          <Stack direction="row" align="center" justify="space-between">
            <Text textStyle="label/S/medium">{resource.label}</Text>
            <Button size="xs" variant="ghost" onClick={() => setResource(undefined)}>
              Close
            </Button>
          </Stack>
          <Text color="fg.muted">The {resource.type} opens here, beside Activity.</Text>
        </Stack>
      )}
      {session && (
        <Stack as="aside" w="40%" borderLeftWidth="1px" p="md" overflowY="auto">
          <Stack direction="row" align="center" justify="space-between">
            <Text textStyle="label/S/medium">Session preview</Text>
            <Button size="xs" variant="ghost" onClick={() => setSession(undefined)}>
              Close
            </Button>
          </Stack>
          {items
            .filter((item) => item.threadId === session)
            .map((item) => (
              <Stack key={item.id}>
                {item.markdown && <Text>{item.markdown}</Text>}
                {item.answer && <Text color="fg.muted">{item.answer.text}</Text>}
              </Stack>
            ))}
        </Stack>
      )}
    </Stack>
  );
}

/** Activity loads the start of a long reply. Expanding it reads the rest in place. */
export const LongReply = () => <LongReplyPreview />;
export const LongReplyUnavailable = () => <LongReplyPreview offline />;

function LongReplyPreview({ offline }: { offline?: boolean }) {
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [items] = useState<ActivityTurn[]>(() => {
    const createdAt = new Date(Date.now() - 24 * 60000).toISOString();
    const turn = {
      threadCreatedAt: createdAt,
      actor: { name: "You" },
      createdAt,
      actions: [],
      status: "completed" as const,
      startsSession: true,
      canReply: true,
      canOpen: true,
      needsResolution: false,
    };
    return [
      {
        ...turn,
        id: "deleted",
        threadId: "deleted",
        markdown: "What did the deleted session report?",
        answer: { text: "The start of a report whose session was deleted.", truncated: true },
        canOpen: false,
      },
      {
        ...turn,
        id: "long",
        threadId: "long",
        markdown: "Which pull requests can merge today?",
        answer: { text: longReply.slice(0, 700), truncated: true },
      },
      ...["Is the release ready?", "Did the nightly pass?", "Are the docs published?", "Is staging healthy?"].map(
        (markdown) => ({
          ...turn,
          id: markdown,
          threadId: markdown,
          markdown,
          answer: { text: "Yes. Every check passed.", truncated: false },
        }),
      ),
    ];
  });
  return (
    <Box h="100dvh">
      <ActivityView
        t={t}
        loading={false}
        busy={false}
        enabled
        name="Supervisor"
        files={{}}
        onFiles={() => undefined}
        upcoming={[]}
        onCancelUpcoming={() => undefined}
        drafts={drafts}
        items={items}
        readMessage={async () => {
          if (offline) throw new Error("Offline");
          return longReply;
        }}
        onDraft={(value, key = "") => setDrafts((current) => ({ ...current, [key]: value }))}
        onSubmit={() => undefined}
        onToggle={() => undefined}
        onThread={() => undefined}
        onAction={() => undefined}
      />
    </Box>
  );
}

export function Instructions() {
  const [instructions, setInstructions] = useState(supervisorInstructions);
  const [editorKey, setEditorKey] = useState(0);
  const [savedInstructions, setSavedInstructions] = useState(instructions);
  return (
    <SettingsView
      t={t}
      section="instructions"
      instructions={
        <Stack gap="md">
          <PreviewHeader
            t={t}
            dirty={instructions !== savedInstructions}
            onSave={() => setSavedInstructions(instructions)}
            onReset={() => {
              setInstructions(savedInstructions);
              setEditorKey((key) => key + 1);
            }}
          />
          <MarkdownEditor
            key={editorKey}
            isEditable
            ariaLabel="Instructions"
            defaultState={savedInstructions}
            onChange={setInstructions}
            fullWidth
          />
        </Stack>
      }
    />
  );
}

export const Memories = {
  description:
    "Compare date subgroups within each category. Use Display settings to group by date instead, then edit a memory in the dialog.",
  render: () => <SettingsView t={t} section="memory" memory={<PreviewMemories t={t} />} />,
};

export function Routines() {
  const routines = usePreviewRoutines(t, true);
  return <SettingsView t={t} section="routines" routines={routines.panel} />;
}

// Simulate a connection loss after the first batch of a long deletion.
export function DeletionRecovery() {
  const [preview] = useState(() => {
    let canDelete = true;
    let reordered = false;
    const listeners = new Set<() => void>();
    const changes = new Set<() => void>();
    let items = ["Daily report", "Running check"].map((name, index) => ({
      id: name,
      name,
      revision: String(index),
      enabled: true,
      active: index === 1,
      time: "09:00",
      timezone: "UTC",
      promptPreview: name,
      deleting: false,
    }));
    const client = {
      events: {
        subscribe: (event: { id: string }, listener: () => void) => {
          if (event.id === agentsChanged.id) changes.add(listener);
          if (event.id === accountEvents.projectSyncChanged.id) listeners.add(listener);
          return () => {
            listeners.delete(listener);
            changes.delete(listener);
          };
        },
      },
      commands: {
        "routines.show": async ({ routineId }: { routineId: string }) => {
          const item = items.find((row) => row.id === routineId);
          if (!item) return { deleted: true };
          if (item.deleting) return { deleted: true, deleting: true };
          return { ...item, prompt: item.promptPreview };
        },
        "ui.routines.list": async ({ cursor }: { cursor?: string }) => ({
          items: items.filter((item) => !reordered || item.active === !cursor).map((item) => ({ ...item, canDelete })),
          nextCursor: reordered && !cursor ? "later" : null,
        }),
        "routines.delete": async ({ routineId, expectedRevision }: { routineId: string; expectedRevision: string }) => {
          const item = items.find((row) => row.id === routineId && row.revision === expectedRevision);
          if (!item || item.active) throw new Error("Routine unavailable");
          if (!item.deleting) {
            items = items.map((row) => (row === item ? { ...row, enabled: false, deleting: true } : row));
            throw new Error("Connection interrupted");
          }
          items = items.filter((row) => row !== item);
        },
      },
    } as unknown as Client;
    return {
      client,
      reorder() {
        if (reordered) return;
        reordered = true;
        const running = items.find((item) => item.active)!;
        for (let i = 1; i < 20; i++) items.push({ ...running, id: String(i), name: `Check ${i}` });
        for (const listener of changes) listener();
      },
      revise() {
        items = items.map((item) => (item.active || item.deleting ? item : { ...item, revision: `${item.revision}1` }));
        for (const listener of changes) listener();
      },
      interrupt() {
        if (!canDelete) return;
        items = items.map((item) => (item.active ? item : { ...item, enabled: false, deleting: true }));
        for (const listener of changes) listener();
      },
      deleteElsewhere() {
        if (!canDelete) return;
        items = items.filter((item) => item.active);
        for (const listener of changes) listener();
      },
      recover() {
        if (!canDelete) return;
        items = items.filter((item) => !item.deleting);
        for (const listener of changes) listener();
      },
      changeSync(enabled: boolean) {
        canDelete = !enabled;
        for (const listener of listeners) listener();
      },
    };
  });
  return (
    <Stack>
      <label>
        <input type="checkbox" onChange={(event) => preview.changeSync(event.target.checked)} /> Project sync
      </label>
      <Button onClick={preview.reorder}>Move to later page</Button>
      <Button onClick={preview.revise}>Update elsewhere</Button>
      <Button onClick={preview.interrupt}>Start cleanup elsewhere</Button>
      <Button onClick={preview.deleteElsewhere}>Delete on another client</Button>
      <Button onClick={preview.recover}>Run scheduler</Button>
      <RoutineSettings client={preview.client} agentId="preview" t={t} enabled={false} />
    </Stack>
  );
}
