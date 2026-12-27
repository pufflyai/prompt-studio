import { Box, Flex, Input, Textarea } from "@chakra-ui/react";
import { useEffect, useRef } from "react";
import type { SettingsControlProps } from "../../settings/settings-list";
import { ParamEditorLabel } from "../param-editor-label";
import { ParamEditorReadOnlyValue } from "../param-editor-read-only-value";
import { useFieldDraft } from "./field-draft";

interface TextInputProps {
  id: string;
  defaultValue: string;
  name: string;
  onChange: (id: string, value: string) => void;
  description: string;
  changeDelay?: number;
  readOnly?: boolean;
  singleLine?: boolean;
  rows?: number;
  hideLabel?: boolean;
  controlProps?: SettingsControlProps;
  fullWidth?: boolean;
  size?: "xs" | "sm";
}

export const TextInput = (props: TextInputProps) => {
  const {
    id,
    defaultValue,
    name,
    onChange,
    description,
    readOnly,
    singleLine = true,
    rows = 3,
    fullWidth = false,
    size = "sm",
  } = props;
  const placeholder = props.hideLabel ? name : undefined;
  const hideLabel = props.hideLabel || Boolean(props.controlProps);
  const inputLabel = props.controlProps ?? { "aria-label": name };
  const { draft: value, setDraft: setValue, focus, blur } = useFieldDraft(defaultValue);
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleChange = (nextValue: string) => {
    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = null;
    if (props.changeDelay === 0) onChange(id, nextValue);
    else
      timeoutRef.current = setTimeout(() => {
        // Leaving the field later must not save this value again over a newer one.
        timeoutRef.current = null;
        onChange(id, nextValue);
      }, props.changeDelay ?? 540);
  };

  useEffect(
    () => () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    },
    [],
  );

  const handleChange = (newValue: string) => {
    setValue(newValue);
    scheduleChange(newValue);
  };

  // Leaving the field is a commit: a form submitted inside the debounce window
  // would otherwise send the value as it was before the last keystrokes.
  const handleBlur = () => {
    const pending = timeoutRef.current;
    blur(Boolean(pending));
    if (!pending) return;
    clearTimeout(pending);
    timeoutRef.current = null;
    onChange(id, value);
  };

  if (readOnly) {
    const valueElement = <ParamEditorReadOnlyValue preserveWhitespace={!singleLine}>{value}</ParamEditorReadOnlyValue>;

    if (singleLine && !fullWidth) {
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
      <Box width="full" minW="0">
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
    <Box width="full" minW="0">
      {singleLine && !fullWidth ? (
        <Flex alignItems="center" justifyContent="space-between" minHeight="var(--param-row-height, 2rem)" gap="xs">
          {!hideLabel && <ParamEditorLabel name={name} description={description} />}
          <Input
            {...inputLabel}
            className="nodrag"
            readOnly={readOnly}
            flex="1"
            maxW="12.5rem"
            size={size}
            type="text"
            placeholder={placeholder}
            value={value}
            onChange={(e) => handleChange(e.target.value)}
            onFocus={focus}
            onBlur={handleBlur}
            onKeyUp={(e) => {
              if (e.key === "Enter") {
                e.currentTarget.blur();
              }
            }}
          />
        </Flex>
      ) : (
        <Box>
          {!hideLabel && (
            <Box mb="xs">
              <ParamEditorLabel name={name} description={description} />
            </Box>
          )}
          {singleLine ? (
            <Input
              {...inputLabel}
              className="nodrag"
              readOnly={readOnly}
              width="100%"
              size={size}
              type="text"
              placeholder={placeholder}
              value={value}
              onChange={(e) => handleChange(e.target.value)}
              onFocus={focus}
              onBlur={handleBlur}
              onKeyUp={(e) => {
                if (e.key === "Enter") {
                  e.currentTarget.blur();
                }
              }}
            />
          ) : (
            <Textarea
              {...inputLabel}
              className="nodrag"
              readOnly={readOnly}
              width="100%"
              size={size}
              placeholder={placeholder}
              value={value}
              onChange={(e) => handleChange(e.target.value)}
              onFocus={focus}
              onBlur={handleBlur}
              rows={rows}
              resize="vertical"
            />
          )}
        </Box>
      )}
    </Box>
  );
};
