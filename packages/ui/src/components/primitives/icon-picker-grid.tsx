import { chakra, Grid, Icon } from "@chakra-ui/react";
import { useRovingFocus } from "@/utils/roving-focus";
import type { IconColorPickerIconOption } from "./icon-options";

const columns = 8;
const keyOf = (value: string | null) => value ?? "none";

const IconCell = chakra("button", {
  base: {
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
    boxSize: "tag-icon-cell",
    borderRadius: "compact",
    color: "fg.muted",
    cursor: "pointer",
    _hover: { bg: "bg.hover" },
  },
});

export interface IconPickerGridProps {
  value?: string | null;
  options: readonly IconColorPickerIconOption[];
  color?: string;
  disabled?: boolean;
  onChange(value: string | null): void;
}

export const IconPickerGrid = (props: IconPickerGridProps) => {
  const { value, options, color, disabled, onChange } = props;
  const selectedColor = color ? `${color}.500` : "fg";
  const selectedBackground = color ? `${color}.500/15` : "bg.active";
  // One Tab stop for the grid; the arrows move by cell and row, and type-ahead finds an icon by name.
  const roving = useRovingFocus<HTMLButtonElement>({
    ids: options.map((entry) => keyOf(entry.value)),
    selectedId: value === undefined ? undefined : keyOf(value),
    columns,
    isDisabled: () => Boolean(disabled),
    getLabel: (id) => options.find((entry) => keyOf(entry.value) === id)?.label,
  });
  return (
    <Grid templateColumns={`repeat(${columns}, 1fr)`} gap="3xs" justifyItems="center">
      {options.map((entry) => {
        const selected = entry.value === value;
        return (
          <IconCell
            key={keyOf(entry.value)}
            type="button"
            disabled={disabled}
            color={selected ? selectedColor : undefined}
            bg={selected ? selectedBackground : undefined}
            _hover={selected ? { bg: selectedBackground } : undefined}
            aria-label={entry.label}
            aria-pressed={selected}
            {...roving.getItemProps(keyOf(entry.value))}
            onClick={() => onChange(entry.value)}
          >
            <Icon as={entry.icon} boxSize="icon-xs" />
          </IconCell>
        );
      })}
    </Grid>
  );
};
