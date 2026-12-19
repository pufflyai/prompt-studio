import { Box, Button, Card, Field, HStack, Input, Text } from "@chakra-ui/react";
import { LazyMarkdownEditor } from "@pstdio/ui/lazy-markdown-editor";
import { ErrorMessage, type Translate } from "./shared";

interface RoutineFields {
  revision?: string;
  name: string;
  prompt: string;
}

interface RoutineEditorProps {
  t: Translate;
  edit: RoutineFields;
  busy?: boolean;
  unavailable?: boolean;
  error?: string;
  onChange(patch: Partial<RoutineFields>): void;
  onSave(): void;
  onCancel(): void;
}

export function RoutineEditor({ t, edit, busy, unavailable, error, onChange, onSave, onCancel }: RoutineEditorProps) {
  return (
    <Card.Root variant="outline" size="sm" borderRadius="xs">
      <Card.Body padding="sm" gap="sm">
        <ErrorMessage error={error} t={t} />
        <Field.Root required>
          <Field.Label>{t("routines.editorTitle", "Title")}</Field.Label>
          <Input size="sm" value={edit.name} onChange={(event) => onChange({ name: event.target.value })} />
        </Field.Root>
        <Field.Root required>
          <Field.Label>{t("routines.editorPrompt", "Prompt")}</Field.Label>
          {edit.revision && (
            <Text textStyle="label/S/regular" color="fg.muted">
              {t("routines.savedVersion", "Saved version")} · {edit.revision.slice(0, 8)}
            </Text>
          )}
          <Box
            w="full"
            minH="28"
            borderWidth="1px"
            borderColor="border"
            borderRadius="xs"
            p="sm"
            _focusWithin={{ borderColor: "border.accent" }}
          >
            <LazyMarkdownEditor
              padding="0"
              placeholder={t("routines.promptHint", "What should Supervisor do?")}
              isEditable
              ariaLabel={t("routines.editorPrompt", "Prompt")}
              defaultState={edit.prompt}
              onChange={(prompt) => onChange({ prompt })}
              fullWidth
            />
          </Box>
        </Field.Root>
        <HStack>
          <Button size="sm" disabled={busy || unavailable || !edit.name.trim() || !edit.prompt.trim()} onClick={onSave}>
            {t("routines.save", "Save routine")}
          </Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={onCancel}>
            {t("agents.cancel", "Cancel")}
          </Button>
        </HStack>
      </Card.Body>
    </Card.Root>
  );
}
