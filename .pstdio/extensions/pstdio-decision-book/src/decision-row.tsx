import { Badge, HStack, Text } from "@chakra-ui/react";
import { Tooltip } from "@pstdio/ui";
import type { KanbanRendererListItem } from "@pstdio/ui/kanban-renderer";
import { CircleDashed, CircleDot, GitFork, PanelsTopLeft } from "lucide-react";
import { plainText } from "./decision-links";

interface RowProps {
  title: string;
  label: string;
  status?: string;
  domain?: string;
  open: () => void;
  visual?: boolean;
  conflict?: string;
  level?: number;
}
export function decisionItem(
  id: string,
  { title, label, status, open, visual, domain, conflict, level }: RowProps,
): KanbanRendererListItem {
  const draft = status === "Draft" || status === "Proposed";
  const Icon = draft ? CircleDashed : CircleDot;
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
        {domain && (
          <Text color="fg.muted" textStyle="label/S/regular" maxW="36" truncate>
            {domain}
          </Text>
        )}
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
