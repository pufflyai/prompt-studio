import { IconButton as ActionIconButton, Button, HStack, Stack, Text } from "@chakra-ui/react";
import { ScrollArea, SearchableMenu } from "@pstdio/ui";
import { MarkdownPreview } from "@pstdio/ui/rich-text";
import { Pencil, Trash2 } from "lucide-react";
import { BookAcceptance } from "./book-acceptance";
import { RuleEditor } from "./book-editor";
import { type Chapter, findRule, type Rule } from "./book-model";
import { RuleIdTag, RuleTag } from "./book-resource-tag";
import { DecisionRow } from "./decision-row";

interface BrowserProps {
  list?: boolean;
  rules: Rule[];
  chapters: Chapter[];
  onMove: (rule: Rule, chapter: number) => void;
  chapter: number;
  selected: string;
  editor: Rule | null;
  onSelect: (ref: string) => void;
  onOpen: (ref: string) => void;
  onEdit: (rule: Rule) => void;
  onRemove: (rule: Rule) => void;
  onSave: (rule: Rule, reason: string) => void;
  onCancel: () => void;
}
interface PreviewProps {
  chapters: Chapter[];
  onMove: (rule: Rule, chapter: number) => void;
  rule: Rule;
  rules: Rule[];
  onOpen: (ref: string) => void;
  onEdit: (rule: Rule) => void;
  onRemove: (rule: Rule) => void;
}
function RulePreview(props: PreviewProps) {
  const { rule, rules, chapters, onMove, onOpen, onEdit } = props;
  return (
    <Stack h="full" minH="0" minW="0" w="full" gap="0">
      <HStack px="md" py="2xs" gap="sm" minW="0" flexShrink="0" borderBottomWidth="1px" borderColor="border.subtle">
        <RuleIdTag reference={rule.ref} />
        <Text textStyle="label/S/regular" color="fg.muted">
          {rule.status === "accepted" ? "Accepted" : "Proposed"}
        </Text>
        <Text as="h2" textStyle="label/M/medium" minW="0" flex="1" truncate title={rule.title}>
          {rule.title}
        </Text>
        <HStack gap="2xs" flexShrink="0">
          <SearchableMenu
            lazyMount
            trigger={
              <Button size="xs" variant="ghost">
                Move
              </Button>
            }
            items={chapters
              .filter(
                (item) =>
                  item.id !== rule.chapter && item.group === chapters.find((entry) => entry.id === rule.chapter)?.group,
              )
              .map((item) => ({ id: String(item.id), label: item.title, onSelect: () => onMove(rule, item.id) }))}
            searchPlaceholder="Choose chapter…"
            emptyState="Add another chapter first"
          />
          <ActionIconButton aria-label="Edit rule" size="xs" variant="ghost" onClick={() => onEdit(rule)}>
            <Pencil />
          </ActionIconButton>
          <ActionIconButton
            aria-label="Propose removal"
            size="xs"
            variant="ghost"
            colorPalette="red"
            onClick={() => props.onRemove(rule)}
          >
            <Trash2 />
          </ActionIconButton>
        </HStack>
      </HStack>
      <ScrollArea flex="1" minH="0">
        <Stack p="md" gap="md">
          <MarkdownPreview defaultState={rule.statement} isEditable={false} fullWidth />
          {rule.rationale && <Text>{rule.rationale}</Text>}
          {rule.governing.length > 0 && (
            <HStack flexWrap="wrap" gap="xs">
              {rule.governing.map((ref) => (
                <RuleTag key={ref} reference={ref} onOpen={onOpen} />
              ))}
            </HStack>
          )}
          <BookAcceptance conditions={rule.acceptance} />
          {rule.related.length > 0 && (
            <Stack gap="sm">
              <Text as="h3" textStyle="label/M/medium">
                Related
              </Text>
              <HStack flexWrap="wrap" gap="xs">
                {rule.related.map((ref) => (
                  <RuleTag key={ref} reference={ref} title={findRule(rules, ref)?.title} onOpen={onOpen} />
                ))}
              </HStack>
            </Stack>
          )}
        </Stack>
      </ScrollArea>
    </Stack>
  );
}
export function BookBrowser(props: BrowserProps) {
  const { rules, chapters, onMove, chapter, selected, editor, onSelect, onOpen, onEdit, onSave, onCancel } = props;
  if (props.list) {
    const results = rules.filter((rule) => rule.chapter === chapter);
    return (
      <ScrollArea flex="1" minH="0">
        <Stack p="md" gap="xs">
          {results.map((rule) => (
            <DecisionRow
              key={rule.ref}
              label={rule.ref}
              title={rule.title}
              description={rule.statement}
              status={rule.status === "accepted" ? "Accepted" : "Proposed"}
              open={() => onSelect(rule.ref)}
            />
          ))}
          {!results.length && <Text color="fg.muted">No decisions yet.</Text>}
        </Stack>
      </ScrollArea>
    );
  }
  const rule = findRule(rules, selected);
  if (editor) return <RuleEditor key={editor.ref} rule={editor} rules={rules} onSave={onSave} onCancel={onCancel} />;
  if (!rule) return <Text p="md">Decision unavailable.</Text>;
  return (
    <RulePreview
      key={rule.ref}
      rule={rule}
      rules={rules}
      chapters={chapters}
      onMove={onMove}
      onOpen={onOpen}
      onEdit={onEdit}
      onRemove={props.onRemove}
    />
  );
}
