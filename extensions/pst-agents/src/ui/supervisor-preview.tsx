import { Button, Card, HStack, Stack } from "@chakra-ui/react";
import { MarkdownEditor } from "@pstdio/ui/rich-text";
import { useEffect, useState } from "react";
import type { MemoryCategory } from "../memory-categories";
import { nextOccurrence, type Routine } from "../routine-config";
import { projectStatusCheck, weeklyReview } from "../supervisor-defaults";
import { AddMemory, DeleteMemoryPrompt, MemoryCard, MemoryList } from "./memory-card";
import { AddRoutine, RoutineCard } from "./routine-card";
import { RoutineEditor } from "./routine-editor";
import type { Translate } from "./shared";

interface PreviewEntry {
  id: string;
  createdAt?: string;
  editedAt?: string;
  category: MemoryCategory;
  content: string;
}
export function PreviewMemories({ t }: { t: Translate }) {
  const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });
  const [entries, setEntries] = useState<PreviewEntry[]>([
    {
      id: "project",
      category: "project",
      content: "**Project codename:** Riverstone",
      createdAt: "2026-04-03T08:30:00Z",
    },
    {
      id: "workflow",
      category: "workflow",
      content: "Run focused checks before proposing a change.",
      createdAt: "2026-04-04T10:00:00Z",
      editedAt: "2026-04-06T14:15:00Z",
    },
  ]);
  const [edit, setEdit] = useState<PreviewEntry>();
  const [deleting, setDeleting] = useState(false);
  const close = () => {
    setEdit(undefined);
    setDeleting(false);
  };
  const editor = edit && (
    <Card.Root variant="outline" borderRadius="xs" size="sm">
      <Card.Body padding="sm" gap="sm">
        {deleting ? (
          <DeleteMemoryPrompt t={t} content={edit.content} />
        ) : (
          <MarkdownEditor
            isEditable
            ariaLabel="Memory entry"
            defaultState={edit.content}
            onChange={(content) => setEdit((current) => current && { ...current, content })}
            fullWidth
          />
        )}
        <HStack>
          <Button
            size="sm"
            colorPalette={deleting ? "red" : undefined}
            disabled={!deleting && !edit.content.trim()}
            onClick={() => {
              if (deleting) setEntries(entries.filter((entry) => entry.id !== edit.id));
              else if (edit.id) {
                setEntries(
                  entries.map((entry) =>
                    entry.id === edit.id && entry.content !== edit.content
                      ? { ...edit, editedAt: new Date().toISOString() }
                      : entry,
                  ),
                );
              } else {
                setEntries([...entries, { ...edit, id: crypto.randomUUID(), createdAt: new Date().toISOString() }]);
              }
              close();
            }}
          >
            {deleting ? "Delete memory" : "Save entry"}
          </Button>
          <Button size="sm" variant="ghost" onClick={close}>
            Cancel
          </Button>
        </HStack>
      </Card.Body>
    </Card.Root>
  );
  return (
    <Stack gap="sm">
      <HStack mb="xs">
        <AddMemory t={t} disabled={!!edit} onClick={() => setEdit({ id: "", category: "general", content: "" })} />
      </HStack>
      {!edit?.id && editor}
      {!!entries.length && (
        <MemoryList>
          {entries.map((entry) =>
            edit?.id === entry.id ? (
              <Stack key={entry.id}>{editor}</Stack>
            ) : (
              <MemoryCard
                key={entry.id}
                content={entry.content}
                category={entry.category}
                createdAt={entry.createdAt}
                editedAt={entry.editedAt}
                dateTime={dateTime}
                t={t}
                disabled={!!edit}
                onEdit={() => setEdit(entry)}
                onDelete={() => {
                  setDeleting(true);
                  setEdit(entry);
                }}
              />
            ),
          )}
        </MemoryList>
      )}
    </Stack>
  );
}

interface PreviewRoutine {
  cadence?: Routine["cadence"];
  id: string;
  name: string;
  prompt: string;
  time: string;
  enabled: boolean;
  dueAt: string;
}
function nextTime(time: string) {
  const now = new Date();
  const next = new Date(now);
  const [hour, minute] = time.split(":").map(Number);
  next.setHours(hour, minute, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  return next.toISOString();
}
function routine(id: string, name: string, prompt: string, time = "09:00"): PreviewRoutine {
  return {
    id,
    name,
    prompt,
    time,
    enabled: true,
    dueAt: nextTime(time),
  };
}

export function usePreviewRoutines(t: Translate, enabled: boolean) {
  const [routines, setRoutines] = useState<PreviewRoutine[]>(() => [
    {
      ...projectStatusCheck,
      id: "status",
      enabled: true,
      dueAt: nextOccurrence(
        projectStatusCheck.time,
        projectStatusCheck.timezone,
        new Date(),
        projectStatusCheck.cadence,
      ),
    },
    {
      ...weeklyReview,
      id: "weekly",
      enabled: true,
      dueAt: nextOccurrence(weeklyReview.time, weeklyReview.timezone, new Date(), weeklyReview.cadence),
    },
    routine(
      "review",
      "Review open pull requests and flag changes that still need a second reviewer",
      "Summarize changes that need a review.",
      "13:30",
    ),
    routine("blockers", "Blockers", "Find tickets waiting on another team.", "16:00"),
  ]);
  const [edit, setEdit] = useState<PreviewRoutine>();
  const [running, setRunning] = useState<string>();
  const [wake] = useState(() => ({
    id: "wake",
    kind: "wake" as const,
    title: "Check the pull request after CI finishes and summarize any failing checks for the release team.",
    dueAt: new Date(Date.now() + 30 * 60000).toISOString(),
  }));
  const [cancelled, setCancelled] = useState<string[]>([]);
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => setRunning(undefined), 2500);
    return () => clearTimeout(timer);
  }, [running]);
  const editor = edit && (
    <RoutineEditor
      t={t}
      edit={edit}
      onChange={(patch) => setEdit((current) => current && { ...current, ...patch })}
      onCancel={() => setEdit(undefined)}
      onSave={() => {
        const saved = { ...edit, id: edit.id || crypto.randomUUID() };
        if (edit.id) setRoutines(routines.map((item) => (item.id === edit.id ? saved : item)));
        else setRoutines([saved, ...routines]);
        setEdit(undefined);
      }}
    />
  );
  return {
    actions: [
      ...routines
        .filter((item) => item.enabled)
        .map(({ id, name, dueAt }) => ({ kind: "routine" as const, id, title: name, dueAt })),
      wake,
    ]
      .filter((item) => !cancelled.includes(item.id))
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt)),
    cancel: (id: string) => setCancelled((current) => [...current, id]),
    panel: (
      <Stack gap="md">
        {!edit && <AddRoutine t={t} onClick={() => setEdit(routine("", "", ""))} />}
        {!edit?.id && editor}
        {routines.map((item) =>
          edit?.id === item.id ? (
            <Stack key={item.id}>{editor}</Stack>
          ) : (
            <RoutineCard
              key={item.id}
              t={t}
              canRun={enabled}
              busy={!!edit}
              running={running === item.id}
              routine={{
                ...item,
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
                promptPreview: item.prompt,
              }}
              onEdit={() => setEdit(item)}
              onDelete={() => setRoutines(routines.filter((entry) => entry.id !== item.id))}
              onRun={() => setRunning(item.id)}
              onPause={() =>
                setRoutines(
                  routines.map((entry) => (entry.id === item.id ? { ...entry, enabled: !entry.enabled } : entry)),
                )
              }
            />
          ),
        )}
      </Stack>
    ),
  };
}
