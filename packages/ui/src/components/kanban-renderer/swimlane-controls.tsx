import { Box, Button, HStack, Icon, IconButton, Text } from "@chakra-ui/react";
import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Plus, X } from "lucide-react";
import { ScrollArea } from "@/components/primitives/scroll-area";
import { DisplayMenuSelect } from "./display-menu-select";
import { getEnumOptions } from "./kanban-renderer-enum-helpers";
import { swimlaneFields } from "./swimlanes";
import type { AttributeDescriptor, EnumOption, KanbanRendererSettings } from "./types";

export interface SwimlaneControlProps {
  attributes: AttributeDescriptor[];
  extensionLaneAvailable?: boolean;
  settings: KanbanRendererSettings;
  onChange: (config: KanbanRendererSettings["swimlanes"]) => void;
}

const LaneName = ({ name }: { name: string }) => {
  const characters = Array.from(name);
  const shortened = characters.length > 32;
  return (
    <Text textStyle="label/S/regular" whiteSpace="normal" overflowWrap="anywhere" title={shortened ? name : undefined}>
      {shortened ? `${characters.slice(0, 17).join("")}…${characters.slice(-13).join("")}` : name}
    </Text>
  );
};

interface LaneRowProps {
  option: EnumOption;
  onRemove: () => void;
  canReorder: boolean;
}

const LaneRow = (props: LaneRowProps) => {
  const { option, onRemove, canReorder } = props;
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: option.value,
    disabled: !canReorder,
  });
  return (
    <HStack
      ref={setNodeRef}
      gap="2xs"
      borderRadius="sm"
      position="relative"
      zIndex={isDragging ? 1 : undefined}
      bg={isDragging ? "bg.muted" : undefined}
      style={{ transform: CSS.Translate.toString(transform && { ...transform, x: 0 }), transition }}
    >
      <HStack
        ref={setActivatorNodeRef}
        {...(canReorder && attributes)}
        {...listeners}
        aria-label={canReorder ? `Reorder ${option.label} lane` : undefined}
        flex="1"
        minW="0"
        gap="xs"
        px="xs"
        minH="1.75rem"
        borderRadius="sm"
        cursor={canReorder ? "grab" : undefined}
        _active={{ cursor: canReorder ? "grabbing" : undefined }}
        _hover={{ bg: canReorder ? "bg.hover" : undefined }}
        focusVisibleRing="inside"
        userSelect="none"
      >
        {canReorder && <Icon as={GripVertical} boxSize="0.875rem" color="fg.muted" />}
        <Box
          colorPalette={option.color ?? "gray"}
          bg="colorPalette.solid"
          boxSize="2"
          flexShrink={0}
          borderRadius="xs"
        />
        <LaneName name={option.label} />
      </HStack>
      <IconButton size="2xs" variant="ghost" aria-label={`Remove ${option.label} lane`} onClick={onRemove}>
        <X />
      </IconButton>
    </HStack>
  );
};

export const SwimlaneControls = ({ attributes, settings, extensionLaneAvailable, onChange }: SwimlaneControlProps) => {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 180, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const fields = swimlaneFields(settings, attributes);
  const config = settings.swimlanes === "extension" ? undefined : settings.swimlanes;
  const fallback = extensionLaneAvailable && settings.swimlanes === "extension" ? "extension" : "none";
  const field = fields.find((f) => f.id === config?.field);
  const options = field ? getEnumOptions(field.type) : [];
  const byValue = new Map(options.map((option) => [option.value, option]));
  const selected = config?.values?.flatMap((value) => byValue.get(value) ?? []) ?? options;
  const values = selected.map((option) => option.value);
  const unused = options.filter((option) => !values.includes(option.value));
  if (!fields.length && !extensionLaneAvailable) return null;
  const update = (values: string[]) => onChange(field && values.length ? { field: field.id, values } : null);
  const reorder = ({ active, over }: DragEndEvent) => {
    if (!over || active.id === over.id) return;
    const from = values.indexOf(String(active.id));
    const to = values.indexOf(String(over.id));
    if (from >= 0 && to >= 0) update(arrayMove(values, from, to));
  };
  return (
    <>
      <DisplayMenuSelect
        label="Swimlanes"
        value={field ? `field:${field.id}` : fallback}
        options={[
          { value: "none", label: "None" },
          ...(extensionLaneAvailable ? [{ value: "extension", label: "Extension lane" }] : []),
          ...fields.map((f) => ({ value: `field:${f.id}`, label: f.label })),
        ]}
        onSelect={(id) => {
          if (id === "none") return onChange(null);
          onChange(id === "extension" ? id : { field: id.slice("field:".length) });
        }}
      />
      {field && (
        <ScrollArea maxH="12rem" flexShrink={0}>
          <DndContext
            sensors={sensors}
            collisionDetection={(args) => (args.pointerCoordinates ? pointerWithin(args) : closestCenter(args))}
            onDragEnd={reorder}
          >
            <SortableContext items={values} strategy={verticalListSortingStrategy}>
              {selected.map((option) => (
                <LaneRow
                  key={option.value}
                  option={option}
                  canReorder={values.length > 1}
                  onRemove={() => update(values.filter((v) => v !== option.value))}
                />
              ))}
            </SortableContext>
          </DndContext>
          {unused.map((option) => (
            <Button
              key={option.value}
              variant="ghost"
              size="xs"
              width="full"
              height="auto"
              minH="1.75rem"
              justifyContent="flex-start"
              color="fg.muted"
              aria-label={`Add ${option.label} lane`}
              onClick={() => update([...values, option.value])}
            >
              <Plus />
              <LaneName name={option.label} />
            </Button>
          ))}
        </ScrollArea>
      )}
    </>
  );
};
