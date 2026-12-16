import { Box, Button, Card, HStack, Stack, Text } from "@chakra-ui/react";
import { MarkdownEditor } from "@pstdio/ui/rich-text";
import { useEffect, useState } from "react";
import type { MemoryCategory } from "../memory-categories";
import { nextOccurrence } from "../routine-config";
import { projectStatusCheck } from "../supervisor-defaults";
import { AddMemory, DeleteMemoryPrompt, MemoryCard, MemoryList } from "./memory-card";
import { ProposalReview } from "./memory-proposals";
import { AddRoutine, RoutineCard } from "./routine-card";
import { RoutineEditor } from "./routine-editor";
import type { Translate } from "./shared";

interface PreviewEntry {
  id: string;
  category: MemoryCategory;
  content: string;
}
export function PreviewMemories({ t }: { t: Translate }) {
  const [entries, setEntries] = useState<PreviewEntry[]>([
    { id: "project", category: "project", content: "**Project codename:** Riverstone" },
    { id: "workflow", category: "workflow", content: "Run focused checks before proposing a change." },
  ]);
  const [pending, setPending] = useState(true);
  const proposed = {
    id: "notes",
    category: "preferences",
    content: "Keep release notes short and lead with the user benefit.",
  } as const;
  const before = entries.map(({ content }) => content).join("\n\n");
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
              else if (edit.id) setEntries(entries.map((entry) => (entry.id === edit.id ? edit : entry)));
              else setEntries([...entries, { ...edit, id: crypto.randomUUID() }]);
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
      <Text as="h2" mt="md" textStyle="label/M/medium">
        Review proposals
      </Text>
      {pending ? (
        <MemoryList>
          <Box p="sm">
            <ProposalReview
              t={t}
              editing={!!edit}
              proposal={{
                candidate: { reason: "You asked for shorter release notes in the last two reviews." },
                messages: [{ id: "note", text: "Please keep release notes short and start with the user benefit." }],
                before,
                after: [before, proposed.content].filter(Boolean).join("\n\n"),
              }}
              onDecide={(decision) => {
                if (decision === "approve") setEntries([...entries, proposed]);
                setPending(false);
              }}
            />
          </Box>
        </MemoryList>
      ) : (
        <Text color="fg.muted">No pending proposals.</Text>
      )}
    </Stack>
  );
}

interface PreviewRoutine {
  revision?: string;
  cadence?: "hourly" | "every-two-hours" | "every-four-hours" | "daily";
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
    revision: id ? crypto.randomUUID() : undefined,
    enabled: true,
    dueAt: nextTime(time),
  };
}

export function usePreviewRoutines(t: Translate, enabled: boolean) {
  const [routines, setRoutines] = useState<PreviewRoutine[]>(() => [
    {
      ...projectStatusCheck,
      id: "status",
      revision: "5d4ce837-2c96-4aaa-acac-a740b1d67a1a",
      enabled: true,
      dueAt: nextOccurrence(
        projectStatusCheck.time,
        projectStatusCheck.timezone,
        new Date(),
        projectStatusCheck.cadence,
      ),
    },
    routine("review", "Review open pull requests", "Summarize changes that need a review.", "13:30"),
    routine("blockers", "Check blocked tickets", "Find tickets waiting on another team.", "16:00"),
  ]);
  const [edit, setEdit] = useState<PreviewRoutine>();
  const [running, setRunning] = useState<string>();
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
        const saved = { ...edit, id: edit.id || crypto.randomUUID(), revision: crypto.randomUUID() };
        if (edit.id) setRoutines(routines.map((item) => (item.id === edit.id ? saved : item)));
        else setRoutines([saved, ...routines]);
        setEdit(undefined);
      }}
    />
  );
  return {
    actions: routines
      .filter((item) => item.enabled && !cancelled.includes(item.id))
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt))
      .slice(0, 3)
      .map(({ id, name, dueAt }) => ({ id, title: name, dueAt })),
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
              onRun={() => setRunning(item.id)}
              onPause={() =>
                setRoutines(
                  routines.map((entry) =>
                    entry.id === item.id ? { ...entry, enabled: !entry.enabled, revision: crypto.randomUUID() } : entry,
                  ),
                )
              }
            />
          ),
        )}
      </Stack>
    ),
  };
}
