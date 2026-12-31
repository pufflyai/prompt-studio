import { Box, Button, HStack, Icon, IconButton, Stack, Text } from "@chakra-ui/react";
import { LazyRichMessage, resolveIconComponent, Tooltip } from "@pstdio/ui";
import type { ReactNode } from "react";
import type { Translate } from "./shared";

const Edit = resolveIconComponent("pencil");
const Delete = resolveIconComponent("trash-2");
const Add = resolveIconComponent("plus");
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
  categoryLabel?: string;
  createdAt?: string;
  editedAt?: string;
  dateTime: Intl.DateTimeFormat;
  disabled?: boolean;
  onEdit(): void;
  onDelete(): void;
  t: Translate;
}

export function MemoryCard(props: MemoryCardProps) {
  const { content, categoryLabel, createdAt, editedAt, dateTime, disabled, onEdit, onDelete, t } = props;
  const edit = t("agents.edit", "Edit");
  const remove = t("agents.deleteMemory", "Delete memory");
  return (
    <HStack minH="tag-editor-row" align="center" gap="compact" px="xs" py="xs" _hover={{ bg: "bg.muted" }}>
      <Box minW="0" flex="1" overflowWrap="anywhere">
        <LazyRichMessage key={content} defaultState={content} fullWidth />
        {(categoryLabel || createdAt || editedAt) && (
          <HStack gap="xs" flexWrap="wrap" color="fg.muted" textStyle="label/S/regular" mt="2xs">
            {categoryLabel && (
              <Text as="span" textStyle="label/S/medium">
                {categoryLabel}
              </Text>
            )}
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
