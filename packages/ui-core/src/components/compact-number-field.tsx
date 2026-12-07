/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { Field, FieldLabel } from "@ui-sdk/react/field";
import { NumberInput, NumberInputControl, NumberInputGroup, NumberInputScrubArea } from "@ui-sdk/react/number-input";

const compactField = css({
  minInlineSize: 0,
  fontSize: "var(--pstdio-font-label)",
  '& [data-slot="number-input"]': {
    display: "grid",
    gridTemplateColumns: "var(--pstdio-param-columns, auto minmax(0, 1fr))",
    alignItems: "center",
    gap: "var(--pstdio-space-xs)",
  },
  '& [data-slot="number-input"], & [data-slot="number-input-group"], & [data-slot="number-input-control"]': {
    minInlineSize: 0,
    inlineSize: "100%",
  },
  '& [data-slot="number-input-control"]': {
    marginInline: 0,
    paddingInline: "var(--pstdio-space-sm)",
    textAlign: "end",
    borderRadius: "var(--ui-radius)",
  },
});

export const CompactNumberField = ({
  label,
  value,
  min,
  max,
  step,
  readOnly,
  onCommit,
}: {
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  readOnly?: boolean;
  onCommit: (value: number) => void;
}) => (
  <Field className="pstdio-compact-number-field" data-pstdio-density="xs" css={compactField}>
    <NumberInput
      value={value}
      min={min}
      max={max}
      step={step}
      readOnly={readOnly}
      onValueChange={(next, details) => {
        if (next === null) details.cancel();
      }}
      onValueCommit={(next) => {
        if (next !== null) onCommit(next);
      }}
    >
      {readOnly ? (
        <FieldLabel>{label}</FieldLabel>
      ) : (
        <NumberInputScrubArea>
          <FieldLabel>{label}</FieldLabel>
        </NumberInputScrubArea>
      )}
      <NumberInputGroup>
        <NumberInputControl />
      </NumberInputGroup>
    </NumberInput>
  </Field>
);
