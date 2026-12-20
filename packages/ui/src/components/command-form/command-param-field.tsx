import { Box, Stack } from "@chakra-ui/react";
import { useId } from "react";
import { ParamEditorField, ParamEditorLabel, ParamEditorRow, SelectionInput } from "../param-editor";
import { buildCommandParam, readCommandParamValue } from "./command-param-descriptors";
import { type CommandParamEntry, type CommandParamValue, isCommandFilesParamValue } from "./command-param-values";

export interface CommandParamFieldProps {
  entry: CommandParamEntry;
  value: CommandParamValue;
  disabled: boolean;
  fullWidth?: boolean;
  inline?: boolean;
  changeDelay?: number;
  onChange: (value: CommandParamValue) => void;
  /** Updates a compound field using its latest stored value. */
  onUpdateValue?: (update: (current: CommandParamValue) => CommandParamValue) => void;
  /** Reports host field validation to the containing command form. */
  onValidationChange?: (error: string | undefined) => void;
}

export const CommandParamField = (props: CommandParamFieldProps) => {
  const { entry, value, disabled, onChange } = props;

  const change = (next: Parameters<typeof readCommandParamValue>[0]) => {
    const nextValue = readCommandParamValue(next, entry);
    if (entry.type !== "files" || !isCommandFilesParamValue(value) || !isCommandFilesParamValue(nextValue)) {
      onChange(nextValue);
      return;
    }

    const refs = entry.multiple === false && nextValue.uploads.length > 0 ? [] : value.refs;
    onChange({ ...nextValue, refs });
  };

  const id = useId();
  const param = buildCommandParam(entry, value);
  if (props.inline && (param.type === "selection" || param.type === "text")) {
    const controlProps = { id: `${id}-control`, "aria-labelledby": id };
    return (
      <Stack gap="xs" minW="0">
        <Box id={id}>
          <ParamEditorLabel name={param.name} description={param.description} />
        </Box>
        {param.type === "selection" ? (
          <SelectionInput
            {...param}
            description={param.description ?? ""}
            size="xs"
            controlProps={controlProps}
            disabled={disabled}
            defaultValue={param.defaultValue ?? ""}
            fullWidth
            hideLabel
            onChange={(_, next) => change(next)}
          />
        ) : (
          <ParamEditorField
            size="xs"
            controlProps={controlProps}
            param={param}
            defaultValues={{}}
            fullWidth
            hideLabel
            changeDelay={0}
            readOnly={disabled}
            onChange={(_, next) => change(next)}
          />
        )}
      </Stack>
    );
  }
  // Pending options must make the existing picker inert, rather than replace
  // its component tree and dismiss an open menu on a search-field blur.
  const selection = param.type === "selection";
  return (
    <ParamEditorRow
      fullWidth={props.fullWidth}
      changeDelay={props.changeDelay}
      param={
        selection
          ? {
              ...param,
              disabled: disabled || param.disabled,
              options: param.options.map((option) => ({
                ...option,
                disabled: disabled || param.disabled || option.disabled,
              })),
            }
          : param
      }
      readOnly={!selection && disabled}
      onChange={(_id, next) => change(next)}
    />
  );
};
