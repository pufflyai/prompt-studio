import { createSlotRecipeContext, type HTMLChakraProps, type RecipeVariantProps } from "@chakra-ui/react";
import { segmentedControlSlotRecipe as recipe } from "@/theme/recipes/segmented-control";
import { useRovingFocus } from "@/utils/roving-focus";

const { withProvider, withContext } = createSlotRecipeContext({ recipe });

type VariantProps = RecipeVariantProps<typeof recipe>;

export interface SegmentedControlRootProps extends HTMLChakraProps<"div">, VariantProps {}
const SegmentedControlRoot = withProvider<HTMLDivElement, SegmentedControlRootProps>("div", "root");

export interface SegmentedControlItemProps extends HTMLChakraProps<"button"> {}
const SegmentedControlItem = withContext<HTMLButtonElement, SegmentedControlItemProps>("button", "item");

export interface SegmentedControlOption {
  value: string;
  label: string;
}

export interface SegmentedControlProps extends Omit<SegmentedControlRootProps, "onChange"> {
  options: SegmentedControlOption[];
  value: string;
  onValueChange: (value: string) => void;
  disabled?: boolean;
  "aria-label"?: string;
}

/** A single-choice radio group: one Tab stop, and the arrow keys, Home and End choose an option. */
export const SegmentedControl = (props: SegmentedControlProps) => {
  const { options, value, onValueChange, disabled, "aria-label": ariaLabel, ...rootProps } = props;
  const roving = useRovingFocus<HTMLButtonElement>({
    ids: options.map((option) => option.value),
    selectedId: value,
    loop: true,
    // A radio group moves with every arrow: Down and Right go forward, Up and Left go back.
    orientation: "both",
    isDisabled: () => Boolean(disabled),
    onMove: onValueChange,
  });

  return (
    <SegmentedControlRoot role="radiogroup" aria-label={ariaLabel} aria-disabled={disabled || undefined} {...rootProps}>
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <SegmentedControlItem
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            data-selected={selected ? "" : undefined}
            disabled={disabled}
            {...roving.getItemProps(option.value)}
            onClick={() => onValueChange(option.value)}
          >
            {option.label}
          </SegmentedControlItem>
        );
      })}
    </SegmentedControlRoot>
  );
};
