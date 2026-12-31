import { HStack, Text } from "@chakra-ui/react";
import { Tooltip } from "@pstdio/ui";
import type { KanbanRendererListItem } from "@pstdio/ui/kanban-renderer";
import { GitFork, PanelsTopLeft } from "lucide-react";
import { plainText } from "./decision-links";

interface RowProps {
  title: string;
  label: string;
  category?: string;
  domain?: string;
  date?: string;
  open: () => void;
  visual?: boolean;
  conflict?: string;
}
export function decisionItem(
  id: string,
  { title, label, open, visual, category, domain, date, conflict }: RowProps,
): KanbanRendererListItem {
  return {
    id,
    eyebrow: label,
    title: plainText(title),
    onClick: open,
    statusIcon: conflict
      ? () => (
          <Tooltip content={`Conflicts with ${conflict}`}>
            <Text as="span" color="orange.fg">
              <GitFork size={14} aria-label={`Conflicts with ${conflict}`} />
            </Text>
          </Tooltip>
        )
      : undefined,
    customSlots: [
      <HStack key="properties" gap="xs">
        {category && (
          <Text textStyle="label/S/medium" color="fg.muted" aria-label={`Category · ${category}`}>
            {category}
          </Text>
        )}
        {domain && (
          <Text color="fg.muted" textStyle="label/S/regular" maxW="36" truncate>
            {domain}
          </Text>
        )}
        {date && (
          <Text color="fg.muted" textStyle="label/S/regular" whiteSpace="nowrap">
            {date}
          </Text>
        )}
        {visual && <PanelsTopLeft size={14} aria-label="Canvas preview" />}
      </HStack>,
    ],
  };
}
