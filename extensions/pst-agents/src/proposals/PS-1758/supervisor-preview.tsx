import { Button, Card, HStack, Stack } from "@chakra-ui/react";
import { MarkdownEditor } from "@pstdio/ui/rich-text";
import { useState } from "react";
import type { MemoryCategory } from "../../memory-categories";
import type { Translate } from "../../ui/shared";
import { AddMemory, DeleteMemoryPrompt, MemoryCard, MemoryList } from "./memory-card";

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
              } else
                setEntries([...entries, { ...edit, id: crypto.randomUUID(), createdAt: new Date().toISOString() }]);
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
