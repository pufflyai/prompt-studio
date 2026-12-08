import { Radio, RadioGroup } from "@ui-sdk/react/radio";
import { IconButtonTooltip } from "./icon-button";

const anchors = [
  ["top-left", "Top left"],
  ["top", "Top"],
  ["top-right", "Top right"],
  ["left", "Left"],
  ["center", "Center"],
  ["right", "Right"],
  ["bottom-left", "Bottom left"],
  ["bottom", "Bottom"],
  ["bottom-right", "Bottom right"],
] as const;

export type AnchorPosition = (typeof anchors)[number][0];

export const AnchorGrid = ({
  label = "Anchor",
  value,
  onValueChange,
  disabled,
}: {
  label?: string;
  value: AnchorPosition;
  onValueChange: (value: AnchorPosition) => void;
  disabled?: boolean;
}) => (
  <RadioGroup
    aria-label={label}
    className="pstdio-anchor-grid"
    value={value}
    disabled={disabled}
    onValueChange={(position) => {
      if (position) onValueChange(position);
    }}
  >
    {anchors.map(([position, name]) => (
      <IconButtonTooltip key={position} label={name}>
        <Radio value={position}>
          <span aria-hidden="true" />
        </Radio>
      </IconButtonTooltip>
    ))}
  </RadioGroup>
);
