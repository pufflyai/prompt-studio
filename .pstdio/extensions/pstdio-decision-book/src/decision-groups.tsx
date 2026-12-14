import { Button, Stack, Text } from "@chakra-ui/react";
import { Boxes, ChevronDown, ChevronRight, Layers } from "lucide-react";
import { type ReactNode, useState } from "react";
import { bookGroups } from "./decision-list";
import type { Decision } from "./decisions";

interface GroupProps {
  title: string;
  count: number;
  children: ReactNode;
  area?: boolean;
  initial: boolean;
  nested?: boolean;
}
function Group({ title, count, children, area, initial, nested }: GroupProps) {
  const [expanded, show] = useState(initial);
  const Chevron = expanded ? ChevronDown : ChevronRight;
  const Icon = title === "Core" ? Layers : Boxes;
  return (
    <Stack gap="0" minW="0">
      <Button
        variant="ghost"
        size="sm"
        h="10"
        aria-expanded={expanded}
        onClick={() => show(!expanded)}
        justifyContent="start"
        position="sticky"
        top={nested ? "10" : "0"}
        zIndex={area ? 2 : 1}
        bg={area ? "bg.muted" : "bg"}
        borderBottomWidth="1px"
        borderColor="border.subtle"
        rounded="0"
        ps={nested ? "lg" : "xs"}
        minW="0"
        title={title}
      >
        <Chevron />
        {area && <Icon />}
        <Text truncate textStyle="label/M/medium">
          {title}
        </Text>
        <Text color="fg.muted" textStyle="label/S/regular">
          {count}
        </Text>
      </Button>
      {expanded && children}
    </Stack>
  );
}
export function DecisionGroups({
  rows,
  mode,
  reveal,
  render,
}: {
  rows: Decision[];
  mode: string;
  reveal: boolean;
  render: (row: Decision) => ReactNode;
}) {
  const groups = bookGroups(rows, mode);
  return [...new Set(groups.map((g) => g.area))].map((area) => {
    const items = groups.filter((g) => g.area === area);
    const content = items.map((group) => (
      <Group
        key={group.label}
        nested={!!area}
        title={group.label}
        count={group.rows.length}
        initial={reveal || !area || group === groups[0]}
      >
        {group.rows.map(render)}
      </Group>
    ));
    if (!area) return content;
    return (
      <Group key={area} title={area} count={items.reduce((sum, g) => sum + g.rows.length, 0)} area initial>
        {content}
      </Group>
    );
  });
}
