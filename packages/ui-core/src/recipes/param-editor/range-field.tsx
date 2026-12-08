import { type ComponentProps, useState } from "react";
import { CompactNumberField } from "../../components/compact-number-field";
import { ValueSlider } from "../../components/value-slider";

type Props = ComponentProps<typeof CompactNumberField> & { min: number; max: number };

export const ParamEditorRangeField = ({ label, min, max, step, readOnly, value, onCommit }: Props) => {
  const [draft, setDraft] = useState<{ value: number; base: number }>();
  const position = draft?.base === value ? draft.value : value;
  const commit = (next: number) => {
    setDraft(undefined);
    onCommit(next);
  };
  return (
    <div className="pstdio-param-range">
      <CompactNumberField
        label={label}
        value={position}
        min={min}
        max={max}
        step={step}
        onCommit={commit}
        readOnly={readOnly}
      />
      <ValueSlider
        label={label}
        min={min}
        max={max}
        step={step}
        value={position}
        readOnly={readOnly}
        onChange={(next) => setDraft(next === value ? undefined : { base: value, value: next })}
        onCommit={commit}
      />
    </div>
  );
};
