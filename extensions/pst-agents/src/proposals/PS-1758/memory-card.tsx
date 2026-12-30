import { Box, Button, Center, HStack, Icon, IconButton, Stack, Text } from "@chakra-ui/react";
import { LazyRichMessage, resolveIconComponent, Tooltip } from "@pstdio/ui";
import type { ReactNode } from "react";
import type { MemoryCategory } from "../../memory-categories";
import type { Translate } from "../../ui/shared";

const categoryIcons = {
  general: resolveIconComponent("brain"),
  project: resolveIconComponent("folder"),
  preferences: resolveIconComponent("sliders-horizontal"),
  workflow: resolveIconComponent("workflow"),
  decisions: resolveIconComponent("circle-check"),
};
const Edit = resolveIconComponent("pencil");
const Delete = resolveIconComponent("trash-2");
const Add = resolveIconComponent("plus");
export const memoryCategoryLabel = (t: Translate, category: MemoryCategory) => {
  const labels = {
    general: t("agents.memoryGeneral", "General"),
    project: t("agents.memoryProject", "Project facts"),
    preferences: t("agents.memoryPreferences", "Preferences"),
    workflow: t("agents.memoryWorkflow", "Workflow"),
    decisions: t("agents.memoryDecisions", "Decisions"),
  };
  return labels[category];
};

export function AddMemory({ t, disabled, onClick }: { t: Translate; disabled?: boolean; onClick(): void }) {
  return (
    <Button size="sm" disabled={disabled} onClick={onClick}>
      {Add && <Add />}
      {t("agents.addMemory", "Add memory")}
    </Button>
  );
}

export function MemoryList({ children }: { children: ReactNode }) {
  return (
    <Stack
      gap="0"
      borderWidth="1px"
      borderRadius="xs"
      borderColor="border.subtle"
      overflow="hidden"
      css={{ "& > * + *": { borderTopWidth: "1px", borderColor: "border.subtle" } }}
    >
      {children}
    </Stack>
  );
}

interface MemoryCardProps {
  content: string;
  category?: MemoryCategory;
  createdAt?: string;
  editedAt?: string;
  dateTime: Intl.DateTimeFormat;
  disabled?: boolean;
  onEdit(): void;
  onDelete(): void;
  t: Translate;
}

export function MemoryCard(props: MemoryCardProps) {
  const { content, category = "general", createdAt, editedAt, dateTime, disabled, onEdit, onDelete, t } = props;
  const CategoryIcon = categoryIcons[category];
  const edit = t("agents.edit", "Edit");
  const remove = t("agents.deleteMemory", "Delete memory");
  const label = memoryCategoryLabel(t, category);
  return (
    <HStack minH="tag-editor-row" align="center" gap="compact" px="xs" py="xs" _hover={{ bg: "bg.muted" }}>
      <Tooltip content={label}>
        <Center role="img" aria-label={label} color="fg.muted" boxSize="7" flexShrink="0">
          {CategoryIcon && <Icon as={CategoryIcon} boxSize="icon-xs" />}
        </Center>
      </Tooltip>
      <Box minW="0" flex="1" overflowWrap="anywhere">
        <LazyRichMessage key={content} defaultState={content} fullWidth />
        {(createdAt || editedAt) && (
          <HStack gap="xs" flexWrap="wrap" color="fg.muted" textStyle="label/S/regular" mt="2xs">
            {createdAt && (
              <time dateTime={createdAt}>
                {t("agents.memoryAdded", "Added")} {dateTime.format(new Date(createdAt))}
              </time>
            )}
            {editedAt && (
              <time dateTime={editedAt}>
                {t("agents.memoryEdited", "Edited")} {dateTime.format(new Date(editedAt))}
              </time>
            )}
          </HStack>
        )}
      </Box>
      <HStack gap="2xs" flexShrink="0" color="fg.muted">
        <Tooltip content={edit}>
          <IconButton size="xs" type="button" aria-label={edit} variant="ghost" disabled={disabled} onClick={onEdit}>
            {Edit && <Icon as={Edit} boxSize="icon-xs" />}
          </IconButton>
        </Tooltip>
        <Tooltip content={remove}>
          <IconButton
            size="xs"
            type="button"
            aria-label={remove}
            variant="ghost"
            disabled={disabled}
            onClick={onDelete}
            _hover={{ color: "fg.error" }}
          >
            {Delete && <Icon as={Delete} boxSize="icon-xs" />}
          </IconButton>
        </Tooltip>
      </HStack>
    </HStack>
  );
}

export function DeleteMemoryPrompt({ t, content }: { t: Translate; content: string }) {
  return (
    <>
      <Text textStyle="label/M/medium">{t("agents.confirmRemoveMemory", "Remove this memory entry?")}</Text>
      <LazyRichMessage key={content} defaultState={content} fullWidth />
    </>
  );
}
