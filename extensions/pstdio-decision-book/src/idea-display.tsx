import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import {
  type CollectionViewStoreInitialState,
  useCollectionViewStore,
  type ViewFilterGroup,
  type ViewFilterRule,
} from "@pstdio/ui/collection-view";
import type { AttributeDescriptor } from "@pstdio/ui/kanban-renderer";
import { decisionGroups, type Grouping } from "./decision-list";
import type { DecisionView } from "./decisions";
import { DisplayMenu } from "./display-menu";

interface Settings {
  mode: Grouping;
  showDomain: boolean;
  showDate: boolean;
  collapsed?: Partial<Record<Grouping, string[]>>;
}
export const ideaDefaults: CollectionViewStoreInitialState<Settings> = {
  settings: { mode: "None", showDomain: false, showDate: true },
};
const decisionDefaults: CollectionViewStoreInitialState<Settings> = {
  settings: { mode: "Hierarchy", showDomain: false, showDate: false },
};
export function useBookView(workspaceId: string, view: DecisionView) {
  const storageKey = `pstdio.decision-book:${view.toLowerCase()}:${workspaceId}`;
  const { settings, setSettings, filter, setFilter, sorts, setSorts } = useCollectionViewStore(
    storageKey,
    view === "Ideas" ? ideaDefaults : decisionDefaults,
    (state) => state,
  );
  return { storageKey, view, ...settings, setSettings, filter, setFilter, sorts, setSorts };
}

// Keep unavailable choices editable in the toolbar without applying them to the list.
export function activeIdeaFilter(filter: ViewFilterGroup, fields: AttributeDescriptor[]) {
  const unavailable = new Set<string>();
  const valid = ({ attributeId, value }: ViewFilterRule) => {
    const type = fields.find((field) => field.id === attributeId)?.type;
    if (type?.kind !== "enum" || !Array.isArray(value) || !Array.isArray(type.options)) {
      return true;
    }
    const options = new Set(type.options.map((option) => option.value));
    const missing = value.filter((name) => !options.has(name));
    for (const name of missing) {
      unavailable.add(name);
    }
    return missing.length === 0;
  };
  const rules = filter.rules.filter(valid);
  const groups = filter.groups?.map((group) => ({ ...group, rules: group.rules.filter(valid) }));
  return { filter: { ...filter, rules, groups }, unavailable: [...unavailable] };
}

export function ideaOptions(field: AttributeDescriptor, rows: { attributes: Record<string, unknown> }[]) {
  if (field.type.kind !== "enum" || !Array.isArray(field.type.options)) {
    return [];
  }
  const counts = new Map<string, number>();
  for (const { attributes } of rows) {
    const value = attributes[field.id];
    if (typeof value === "string") {
      counts.set(value, (counts.get(value) ?? 0) + 1);
    }
  }
  return field.type.options.map((option) => ({ ...option, count: counts.get(option.value) ?? 0 }));
}

const grouping = ["None", ...decisionGroups] as const;
export const ideaDates = [
  { id: "createdAt", label: "Creation date", type: { kind: "date" }, filterable: true, sortable: true },
  { id: "activity", label: "Last activity", type: { kind: "date" }, filterable: true, sortable: true },
] as const;
const fields = ["None", ...ideaDates.map((field) => field.label)];
const directions = ["Newest first", "Oldest first"] as const;
export function IdeaDisplay({ feed }: { feed: ReturnType<typeof useBookView> }) {
  const { mode, setSettings, sorts, setSorts, showDomain, showDate } = feed;
  const [sort] = sorts;
  const sortBy = (label: string) => {
    const field = ideaDates.find((field) => field.label === label);
    setSorts(field ? [{ attributeId: field.id, direction: sort?.direction ?? "desc" }] : []);
  };
  const selected = ideaDates.find((field) => field.id === sort?.attributeId)?.label ?? "None";
  return (
    <Stack gap="2xs">
      <DisplayMenu label="Grouping" options={grouping} value={mode} select={(mode) => setSettings({ mode })} />
      <DisplayMenu label="Sort by" options={fields} value={selected} select={sortBy} />
      {sort && (
        <DisplayMenu
          label="Direction"
          options={directions}
          value={sort.direction === "desc" ? "Newest first" : "Oldest first"}
          select={(value) => setSorts([{ ...sort, direction: value === "Newest first" ? "desc" : "asc" }])}
        />
      )}
      <Text textStyle="label/XS/medium" color="fg.muted" px="xs" pt="xs">
        PROPERTIES
      </Text>
      <HStack gap="2xs" px="xs">
        <Button
          size="2xs"
          variant="ghost"
          aria-pressed={showDomain}
          onClick={() => setSettings({ showDomain: !showDomain })}
        >
          Domain
        </Button>
        <Button size="2xs" variant="ghost" aria-pressed={showDate} onClick={() => setSettings({ showDate: !showDate })}>
          Date
        </Button>
      </HStack>
    </Stack>
  );
}
