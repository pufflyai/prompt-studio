import { Box, Flex, Input } from "@chakra-ui/react";
import { useEffect, useRef, useState } from "react";
import type { SettingsControlProps } from "../../settings/settings-list";
import { ParamEditorLabel } from "../param-editor-label";
import { ParamEditorReadOnlyValue } from "../param-editor-read-only-value";
import { formatReadOnlyDate } from "./date-value";

interface DateInputProps {
  id: string;
  defaultValue: string;
  name: string;
  min?: string;
  max?: string;
  onChange: (id: string, value: string) => void;
  description: string;
  readOnly?: boolean;
  hideLabel?: boolean;
  controlProps?: SettingsControlProps;
  tooltipPlacement?: "top" | "right" | "bottom" | "left";
  fullWidth?: boolean;
  size?: "xs" | "sm";
}

export const DateInput = (props: DateInputProps) => {
  const {
    id,
    defaultValue,
    name,
    min,
    max,
    onChange,
    description,
    readOnly,
    hideLabel = false,
    fullWidth = false,
    size = "sm",
  } = props;
  const [value, setValue] = useState(defaultValue);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleChange = (nextValue: string) => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => onChange(id, nextValue), 540);
  };

  useEffect(() => {
    setValue(defaultValue);
  }, [defaultValue]);

  const handleChange = (newValue: string) => {
    setValue(newValue);
    scheduleChange(newValue);
  };

  if (readOnly) {
    const valueElement = <ParamEditorReadOnlyValue>{formatReadOnlyDate(value)}</ParamEditorReadOnlyValue>;

    if (fullWidth) {
      return (
        <Box>
          {!hideLabel && (
            <Box mb="xs">
              <ParamEditorLabel name={name} description={description} />
            </Box>
          )}
          {valueElement}
        </Box>
      );
    }

    return (
      <Box>
        <Flex alignItems="center" justifyContent="space-between" minHeight="var(--param-row-height, 2rem)" gap="xs">
          {!hideLabel && <ParamEditorLabel name={name} description={description} />}
          {valueElement}
        </Flex>
      </Box>
    );
  }

  return (
    <Box>
      {fullWidth ? (
        <Box>
          {!hideLabel && (
            <Box mb="xs">
              <ParamEditorLabel name={name} description={description} />
            </Box>
          )}
          <Input
            className="nodrag"
            readOnly={readOnly}
            width="100%"
            size={size}
            type="date"
            {...props.controlProps}
            placeholder={hideLabel ? name : undefined}
            value={value}
            min={min}
            max={max}
            onChange={(e) => handleChange(e.target.value)}
            onKeyUp={(e) => {
              if (e.key === "Enter") {
                e.currentTarget.blur();
              }
            }}
          />
        </Box>
      ) : (
        <Flex alignItems="center" justifyContent="space-between" minHeight="var(--param-row-height, 2rem)" gap="xs">
          {!hideLabel && <ParamEditorLabel name={name} description={description} />}
          <Input
            className="nodrag"
            readOnly={readOnly}
            width="8.75rem"
            size={size}
            type="date"
            {...props.controlProps}
            placeholder={hideLabel ? name : undefined}
            value={value}
            min={min}
            max={max}
            onChange={(e) => handleChange(e.target.value)}
            onKeyUp={(e) => {
              if (e.key === "Enter") {
                e.currentTarget.blur();
              }
            }}
          />
        </Flex>
      )}
    </Box>
  );
};
