/** @jsxImportSource @emotion/react */
import { Button } from "@ui-sdk/react/button";
import { Circle } from "lucide-react";
import { row } from "../../components/layout";
import { SessionChoice, type SessionChoiceOption } from "./session-choice";

type ParameterValue = string | boolean;

interface Parameter {
  id: string;
  label: string;
  control?: "command";
}

export type SessionParameter = Parameter &
  (
    | { type: "select"; defaultValue: string; options: readonly SessionChoiceOption[] }
    | { type: "boolean"; defaultValue: boolean }
  );

export const SessionParameters = ({
  parameters,
  overrides,
  onChange,
  disabled,
}: {
  parameters: readonly SessionParameter[];
  overrides: Readonly<Record<string, ParameterValue>>;
  onChange: (overrides: Record<string, ParameterValue>) => void;
  disabled?: boolean;
}) => {
  const update = (parameter: SessionParameter, value: ParameterValue) => {
    const next = { ...overrides, [parameter.id]: value };
    if (value === parameter.defaultValue) delete next[parameter.id];
    onChange(next);
  };
  return (
    <div css={[row, { gap: "var(--pstdio-space-xs)", flexWrap: "nowrap", flexShrink: 0 }]}>
      {parameters
        .filter(({ control }) => control !== "command")
        .map((parameter) => {
          const { id, label, defaultValue } = parameter;
          const override = overrides[id];
          if (parameter.type === "select") {
            const value =
              typeof override === "string" && parameter.options.some((option) => option.value === override)
                ? override
                : parameter.defaultValue;
            return (
              <SessionChoice
                key={id}
                label={label}
                value={value}
                options={parameter.options}
                disabled={disabled}
                onChange={(value) => update(parameter, value)}
              />
            );
          }
          const checked = typeof override === "boolean" ? override : Boolean(defaultValue);
          return (
            <Button
              key={id}
              type="button"
              className="pstdio-action-quiet"
              aria-pressed={checked}
              disabled={disabled}
              onClick={() => update(parameter, !checked)}
            >
              <Circle fill={checked ? "currentColor" : "none"} aria-hidden="true" />
              {label}
            </Button>
          );
        })}
    </div>
  );
};
