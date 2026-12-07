import { Slider, SliderControl, SliderIndicator, SliderThumb, SliderTrack } from "@ui-sdk/react/slider";

interface ValueSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  className?: string;
  readOnly?: boolean;
  onChange: (value: number) => void;
  onCommit?: (value: number) => void;
}

export const ValueSlider = ({
  label,
  value,
  min,
  max,
  step = 1,
  className,
  readOnly,
  onChange,
  onCommit,
}: ValueSliderProps) => (
  <Slider
    className={className}
    value={value}
    min={min}
    max={max}
    step={step}
    readOnly={readOnly}
    onValueChange={(position) => {
      if (typeof position === "number") onChange(position);
    }}
    onValueCommit={
      onCommit &&
      ((position) => {
        if (typeof position === "number") onCommit(position);
      })
    }
  >
    <SliderControl>
      <SliderTrack>
        <SliderIndicator />
        <SliderThumb aria-label={label} />
      </SliderTrack>
    </SliderControl>
  </Slider>
);
