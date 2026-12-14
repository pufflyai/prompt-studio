import { Badge, HStack, Stack, Text } from "@chakra-ui/react";
import { ListRow, Tooltip } from "@pstdio/ui";
import type { KanbanRendererListItem } from "@pstdio/ui/kanban-renderer";
import { CircleDashed, CircleDot, GitFork, PanelsTopLeft } from "lucide-react";
import { useState } from "react";
import { plainText } from "./decision-links";

interface RowProps {
  title: string;
  description?: string;
  label: string;
  status?: string;
  context?: string;
  open: () => void;
  visual?: boolean;
  conflict?: string;
  level?: number;
}
export function decisionItem(
  id: string,
  { title, description, label, status, open, visual, context, conflict, level }: RowProps,
): KanbanRendererListItem {
  const draft = status === "Draft" || status === "Proposed";
  const Icon = draft ? CircleDashed : CircleDot;
  const details = [context, description && plainText(description)].filter(Boolean).join("\n");
  return {
    id,
    eyebrow: label,
    title: plainText(title),
    onClick: open,
    expandOnClick: false,
    statusIcon: conflict
      ? () => (
          <Tooltip content={`Conflicts with ${conflict}`}>
            <Text as="span" color="orange.fg">
              <GitFork size={14} aria-label={`Conflicts with ${conflict}`} />
            </Text>
          </Tooltip>
        )
      : undefined,
    children: details ? [{ id: `decision-preview-${id}`, title: details, onClick: open }] : undefined,
    customSlots: [
      <HStack key="properties" gap="xs">
        {visual && <PanelsTopLeft size={14} aria-label="Canvas preview" />}
        {level !== undefined && (
          <Text color="fg.muted" textStyle="label/S/regular">
            L{level}
          </Text>
        )}
        {status && (
          <Badge variant="subtle" colorPalette={draft ? "gray" : "purple"} size="sm">
            <Icon size={12} />
            {status}
          </Badge>
        )}
      </HStack>,
    ],
  };
}
export function DecisionRow(props: RowProps) {
  const [expanded, show] = useState(false);
  const item = decisionItem(props.label, props);
  return (
    <Stack gap="0">
      <ListRow
        id={item.id}
        variant="collection"
        label={`${item.eyebrow}  ${item.title}`}
        endContent={item.customSlots}
        isContainer={!!item.children}
        isExpanded={expanded}
        showExpandToggle
        expandOnClick={false}
        onToggleExpand={() => show(!expanded)}
        onActivate={props.open}
      />
      {expanded && (
        <Text px="lg" py="xs" color="fg.muted" whiteSpace="pre-wrap" textStyle="paragraph/S/regular">
          {item.children?.[0].title}
        </Text>
      )}
    </Stack>
  );
}
