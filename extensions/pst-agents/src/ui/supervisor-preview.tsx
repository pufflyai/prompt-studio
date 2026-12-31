import { Stack } from "@chakra-ui/react";
import { useEffect, useState } from "react";
import { defaultCategories } from "../memory-categories";
import { editMemory } from "../memory-edits";
import { nextOccurrence, type Routine } from "../routine-config";
import { projectStatusCheck, weeklyReview } from "../supervisor-defaults";
import { MemoryPanel, type PanelMemory } from "./memory-settings";
import { AddRoutine, RoutineCard } from "./routine-card";
import { RoutineEditor } from "./routine-editor";
import type { Translate } from "./shared";

export function PreviewMemories({ t }: { t: Translate }) {
  const [memory, setMemory] = useState<PanelMemory>({
    revision: "example",
    categories: defaultCategories,
    entries: [
      {
        entryId: "project",
        category: "project",
        content: "**Project codename:** Riverstone",
        createdAt: "2026-04-03T08:30:00Z",
        provenance: [{ kind: "verified-fact" }],
      },
      {
        entryId: "release",
        category: "project",
        content: "Ship releases on Tuesdays.",
        createdAt: "2026-04-05T07:45:00Z",
        provenance: [{ kind: "user-authored" }],
      },
      {
        entryId: "docs",
        category: "project",
        content: "Publish the release notes in English and French.",
        createdAt: "2026-04-05T10:00:00Z",
        provenance: [{ kind: "verified-fact" }],
      },
      {
        entryId: "checks",
        category: "workflow",
        content: "Run focused checks before proposing a change.",
        createdAt: "2026-04-05T09:30:00Z",
        editedAt: "2026-04-06T14:15:00Z",
        provenance: [{ kind: "correction" }],
      },
    ],
  });
  return (
    <MemoryPanel
      t={t}
      memory={memory}
      readLatest={async () => memory.revision}
      refresh={async () => {}}
      apply={async (_, operation) => {
        const revision = crypto.randomUUID();
        setMemory({ ...editMemory(memory, [operation], new Date().toISOString()), revision });
        return revision;
      }}
    />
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
