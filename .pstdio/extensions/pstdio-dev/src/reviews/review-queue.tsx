import { createListCollection, HStack, Icon, Select, Text } from "@chakra-ui/react";
import { ScrollArea, TreeList, type TreeListNode } from "@pstdio/ui";
import { RefreshCw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { groups, type QueueItem, reasons, reasonsOf, requestKinds } from "./status";

interface QueueProps {
  items: QueueItem[];
  selected?: QueueItem;
  disabled: boolean;
  onSelect: (item: QueueItem) => void;
}

const reference = (item: QueueItem) => (item.review ? `#${item.review.pr}` : item.request.ticket.label);

const Trailing = (props: { children: string | number }) => (
  <Text as="span" textStyle="label/S/regular" color="fg.muted">
    {props.children}
  </Text>
);

const itemNode = (item: QueueItem, props: QueueProps): TreeListNode => {
  const kind = item.review ? reasons[reasonsOf(item.review)[0]!] : requestKinds[item.request.request.kind];
  const updated = item.group === "pending" && item.review?.activity[0]?.kind === "updated";
  return {
    id: item.id,
    label: item.title,
    icon: <Icon as={kind.icon} aria-label={kind.label} />,
    iconColor: item.request ? "fg.warning" : "fg.muted",
    endContent: (
      <HStack gap="2xs" color="fg.info">
        {updated && <Icon as={RefreshCw} size="xs" aria-label="Updated" />}
        <Trailing>{reference(item)}</Trailing>
      </HStack>
    ),
    tooltip: updated ? `${item.title} · Updated` : item.title,
    disabled: props.disabled,
    onActivate: () => props.onSelect(item),
  };
};

const QueueTree = (props: QueueProps) => {
  const { items, selected } = props;
  const [expanded, setExpanded] = useState<string[]>(["pending"]);
  const tree = useRef<HTMLDivElement>(null);
  const selectedId = selected?.id;
  useEffect(() => {
    const row = tree.current?.querySelector(`[data-tree-list-focus-id="${CSS.escape(selectedId ?? "")}"]`);
    row?.scrollIntoView({ block: "nearest" });
  }, [selectedId]);
  const nodes = groups.flatMap(({ id, label }): TreeListNode[] => {
    const rows = items.filter((item) => item.group === id);
    // Keep the working queue in place when it is empty. The other folders only appear with content.
    if (!rows.length && id !== "pending") return [];
    return [
      {
        id,
        label,
        isContainer: true,
        endContent: <Trailing>{rows.length}</Trailing>,
        children: rows.map((item) => itemNode(item, props)),
      },
    ];
  });
  return (
    <ScrollArea hideBelow="md" w="72" flexShrink={0} borderRightWidth="1px" borderColor="border.subtle">
      <nav ref={tree} aria-label="Review queue">
        <TreeList
          sections={[{ id: "reviews", collapsible: false, nodes }]}
          expandedSectionIds={["reviews"]}
          expandedNodeIds={expanded}
          activeNodeId={selectedId}
          rowVariant="tree"
          onToggleNode={(id) =>
            setExpanded(expanded.includes(id) ? expanded.filter((item) => item !== id) : [...expanded, id])
          }
        />
      </nav>
    </ScrollArea>
  );
};

const QueueSelect = (props: QueueProps) => {
  const { items, selected, disabled, onSelect } = props;
  const collection = createListCollection({
    items: groups.flatMap(({ id, label }) =>
      items
        .filter((item) => item.group === id)
        .map((item) => ({ value: item.id, label: `${reference(item)} · ${item.title}`, group: label, item })),
    ),
    groupBy: (option) => option.group,
  });
  return (
    <Select.Root
      hideFrom="md"
      collection={collection}
      disabled={disabled}
      value={selected ? [selected.id] : []}
      onValueChange={(event) => {
        if (event.items[0]) onSelect(event.items[0].item);
      }}
      size="sm"
      px="md"
      pt="sm"
    >
      <Select.Control>
        <Select.Trigger aria-label="Choose review">
          <Select.ValueText placeholder="Browse reviews" />
        </Select.Trigger>
        <Select.IndicatorGroup>
          <Select.Indicator />
        </Select.IndicatorGroup>
      </Select.Control>
      <Select.Positioner>
        <Select.Content>
          <ScrollArea maxH="xs">
            {collection.group().map(([group, options]) => (
              <Select.ItemGroup key={group}>
                <Select.ItemGroupLabel>
                  <HStack justify="space-between">
                    {group} <Trailing>{options.length}</Trailing>
                  </HStack>
                </Select.ItemGroupLabel>
                {options.map((option) => (
                  <Select.Item item={option} key={option.value}>
                    <Select.ItemText>{option.label}</Select.ItemText>
                    <Select.ItemIndicator />
                  </Select.Item>
                ))}
              </Select.ItemGroup>
            ))}
          </ScrollArea>
        </Select.Content>
      </Select.Positioner>
    </Select.Root>
  );
};

export const ReviewQueue = (props: QueueProps) => (
  <>
    <QueueTree {...props} />
    <QueueSelect {...props} />
  </>
);
