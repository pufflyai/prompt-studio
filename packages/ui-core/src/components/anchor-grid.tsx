import { IconButton } from "./icon-button";

const anchors = [
  ["top-left", "Top left", 6, 6],
  ["top", "Top", 12, 6],
  ["top-right", "Top right", 18, 6],
  ["left", "Left", 6, 12],
  ["center", "Center", 12, 12],
  ["right", "Right", 18, 12],
  ["bottom-left", "Bottom left", 6, 18],
  ["bottom", "Bottom", 12, 18],
  ["bottom-right", "Bottom right", 18, 18],
] as const;

export type AnchorPosition = (typeof anchors)[number][0];

export const AnchorGrid = ({
  label = "Anchor",
  value,
  onValueChange,
}: {
  label?: string;
  value: AnchorPosition;
  onValueChange: (value: AnchorPosition) => void;
}) => (
  <fieldset className="pstdio-anchor-grid">
    <legend>{label}</legend>
    {anchors.map(([position, name, x, y]) => (
      <IconButton
        key={position}
        aria-label={name}
        aria-pressed={position === value}
        data-variant="ghost"
        onClick={() => onValueChange(position)}
      >
        <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
          <rect
            x="3"
            y="3"
            width="18"
            height="18"
            stroke="currentColor"
            strokeWidth="var(--pstdio-icon-stroke-width)"
          />
          <circle cx={x} cy={y} r="1.75" fill="currentColor" />
        </svg>
      </IconButton>
    ))}
  </fieldset>
);
