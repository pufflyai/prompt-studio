/** @jsxImportSource @emotion/react */
import { type AsyncOptionsContext, useAsyncOptions } from "@ui-sdk/react/async-options";
import { Button } from "@ui-sdk/react/button";
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxItemIndicator,
  ComboboxList,
  ComboboxStatus,
} from "@ui-sdk/react/combobox";
import { Field, FieldDescription, FieldError, FieldLabel } from "@ui-sdk/react/field";
import { Input } from "@ui-sdk/react/input";
import {
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
} from "@ui-sdk/react/number-input";
import { PasswordInput, PasswordInputControl, PasswordInputToggle } from "@ui-sdk/react/password-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIndicator,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { Textarea } from "@ui-sdk/react/textarea";
import { Check, Eye, Minus, Plus } from "lucide-react";
import { type ReactNode, useId, useRef, useState } from "react";
import { IconButtonTooltip } from "./components/icon-button";
import { row, stack } from "./components/layout";
import { FileSelector } from "./recipes/file-browser/file-selector";
import { DatePickerControl } from "./recipes/param-editor/date-picker-control";
import { ParamEditor } from "./recipes/param-editor/param-editor";

const optionLabel = {
  display: "block",
  flex: "1 1 auto",
  minInlineSize: 0,
  overflow: "hidden",
  textOverflow: "ellipsis",
  whiteSpace: "nowrap",
} as const;

export interface ParameterOption {
  value: string;
  label: string;
  disabled?: boolean;
}

interface ParameterBase {
  id: string;
  label: string;
  description?: string;
  required?: boolean;
  disabled?: boolean;
}

export type ParameterDefinition = ParameterBase &
  (
    | { kind: "text" | "multiline" | "password" | "boolean" | "readonly" }
    | { kind: "number"; min?: number; max?: number; step?: number }
    | { kind: "date"; min?: string; max?: string }
    | { kind: "select"; options: readonly ParameterOption[] }
    | {
        kind: "lookup";
        load: (
          query: string,
          context: AsyncOptionsContext,
        ) => Promise<
          | ParameterOption[]
          | {
              items: ParameterOption[];
              hasMore?: boolean;
            }
        >;
      }
    | { kind: "files"; accept?: string; multiple?: boolean }
    | { kind: "custom"; control: (props: ParameterControlProps) => ReactNode }
  );

export type ParameterValue = string | number | boolean | File[] | ParameterOption | null;
export type ParameterValues = Readonly<Record<string, ParameterValue | undefined>>;

export interface ParameterControlProps {
  id: string;
  value: ParameterValue | undefined;
  disabled: boolean;
  onChange: (value: ParameterValue) => void;
}

const LookupControl = ({
  field,
  control,
}: {
  field: Extract<ParameterDefinition, { kind: "lookup" }>;
  control: ParameterControlProps;
}) => {
  const value =
    typeof control.value === "object" && control.value && !Array.isArray(control.value) ? control.value : null;
  const results = useAsyncOptions(
    async (query, context) => {
      const response = await field.load(query, context);
      const page = Array.isArray(response) ? { items: response } : response;
      return { items: page.items.map((option) => ({ option, query })), hasMore: page.hasMore };
    },
    { immediate: true, query: value?.label ?? "" },
  );
  // The SDK keeps the last page while loading. Only present options for the current search.
  const options = results.items.filter(({ query }) => query === results.query).map(({ option }) => option);
  const input = useRef<HTMLInputElement>(null);
  const [composingQuery, setComposingQuery] = useState<string>();
  return (
    <div css={stack}>
      <Combobox<ParameterOption>
        items={options.map((option) => ({ value: option, label: option.label, disabled: option.disabled }))}
        value={value}
        query={composingQuery ?? results.query}
        itemToValue={(option) => option.value}
        itemToLabel={(option) => option.label}
        isItemEqualToValue={(option, selected) => option.value === selected.value}
        filter={false}
        autoHighlight="always"
        disabled={control.disabled}
        required={field.required}
        status={results.status}
        onQueryChange={(query, details) => {
          if (results.status === "error" && (details.reason === "focus-out" || details.reason === "outside-press"))
            return;
          setComposingQuery(details.composing ? query : undefined);
          results.setQuery(query, details);
        }}
        onValueChange={control.onChange}
        onLoadMore={results.hasMore && results.status === "idle" ? results.loadMore : undefined}
      >
        <ComboboxInput id={control.id} ref={input} />
        <ComboboxContent>
          <ComboboxList>
            {options.map((option) => (
              <ComboboxItem key={option.value} value={option} disabled={option.disabled}>
                <span css={optionLabel} title={option.label}>
                  {option.label}
                </span>
                <ComboboxItemIndicator>
                  <Check aria-hidden="true" />
                </ComboboxItemIndicator>
              </ComboboxItem>
            ))}
          </ComboboxList>
          {results.status === "loading" && <ComboboxStatus>Loading options…</ComboboxStatus>}
          {results.status === "idle" && <ComboboxEmpty>No matching options</ComboboxEmpty>}
        </ComboboxContent>
      </Combobox>
      {results.status === "error" && (
        <div css={row}>
          <span role="alert">Could not load options</span>
          <Button
            type="button"
            disabled={control.disabled}
            onClick={() => {
              input.current?.focus();
              results.reload();
            }}
          >
            Retry
          </Button>
        </div>
      )}
    </div>
  );
};

const ParameterControl = ({
  field,
  id,
  value,
  disabled,
  onChange,
}: { field: ParameterDefinition } & ParameterControlProps) => {
  const text = typeof value === "string" ? value : "";
  const common = { id, disabled, required: field.required };
  switch (field.kind) {
    case "text":
      return <Input {...common} value={text} onChange={(event) => onChange(event.currentTarget.value)} />;
    case "password":
      return (
        <PasswordInput value={text} disabled={disabled} required={field.required} onValueChange={onChange}>
          <PasswordInputControl id={id} />
          <IconButtonTooltip label={`Show ${field.label}`}>
            <PasswordInputToggle>
              <Eye aria-hidden="true" />
            </PasswordInputToggle>
          </IconButtonTooltip>
        </PasswordInput>
      );
    case "multiline":
      return <Textarea {...common} value={text} onChange={(event) => onChange(event.currentTarget.value)} />;
    case "date":
      return (
        <DatePickerControl
          inputId={id}
          value={text || null}
          disabled={disabled}
          required={field.required}
          min={field.min}
          max={field.max}
          onValueChange={onChange}
        />
      );
    case "number":
      return (
        <NumberInput
          value={typeof value === "number" ? value : null}
          disabled={disabled}
          required={field.required}
          min={field.min}
          max={field.max}
          step={field.step}
          onValueChange={onChange}
        >
          <NumberInputGroup>
            <IconButtonTooltip label={`Decrease ${field.label}`}>
              <NumberInputDecrement>
                <Minus aria-hidden="true" />
              </NumberInputDecrement>
            </IconButtonTooltip>
            <NumberInputControl id={id} />
            <IconButtonTooltip label={`Increase ${field.label}`}>
              <NumberInputIncrement>
                <Plus aria-hidden="true" />
              </NumberInputIncrement>
            </IconButtonTooltip>
          </NumberInputGroup>
        </NumberInput>
      );
    case "boolean":
      return (
        <Switch id={id} checked={value === true} disabled={disabled} onCheckedChange={onChange}>
          <SwitchThumb />
        </Switch>
      );
    case "select":
      return (
        <Select value={text || null} disabled={disabled} required={field.required} onValueChange={onChange}>
          <SelectTrigger id={id} css={{ minInlineSize: 0, maxInlineSize: "100%" }}>
            <SelectValue css={optionLabel} placeholder="Select an option" />
          </SelectTrigger>
          <SelectContent>
            {field.options.map((option) => (
              <SelectItem key={option.value} value={option.value} label={option.label} disabled={option.disabled}>
                <span css={optionLabel} title={option.label}>
                  {option.label}
                </span>
                <SelectItemIndicator>
                  <Check aria-hidden="true" />
                </SelectItemIndicator>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    case "lookup":
      return <LookupControl field={field} control={{ id, value, disabled, onChange }} />;
    case "files":
      return (
        <FileSelector
          id={id}
          disabled={disabled}
          local={{
            value: Array.isArray(value) ? value : [],
            onChange,
            accept: field.accept,
            multiple: field.multiple,
            required: field.required,
          }}
        />
      );
    case "readonly":
      return <output id={id}>{text}</output>;
    case "custom": {
      const CustomControl = field.control;
      return <CustomControl id={id} value={value} disabled={disabled} onChange={onChange} />;
    }
  }
};

export interface ParameterFieldProps {
  field: ParameterDefinition;
  value?: ParameterValue;
  disabled?: boolean;
  error?: string;
  onChange: (value: ParameterValue) => void;
}

export const ParameterField = ({ field, value, disabled, error, onChange }: ParameterFieldProps) => {
  const id = useId();
  return (
    <Field
      name={field.id}
      disabled={disabled || field.disabled}
      invalid={Boolean(error)}
      className="pstdio-param-field"
      data-pstdio-density="xs"
      data-layout={
        field.kind === "multiline" || field.kind === "files" || field.description || error ? "stacked" : "inline"
      }
    >
      <FieldLabel htmlFor={id}>{field.label}</FieldLabel>
      <ParameterControl
        id={id}
        field={field}
        value={value}
        disabled={Boolean(disabled || field.disabled)}
        onChange={onChange}
      />
      {field.description && <FieldDescription>{field.description}</FieldDescription>}
      {error && <FieldError>{error}</FieldError>}
    </Field>
  );
};

export interface ParameterFieldsProps {
  fields: readonly ParameterDefinition[];
  values: ParameterValues;
  errors?: Readonly<Record<string, string | undefined>>;
  disabled?: boolean;
  onChange: (id: string, value: ParameterValue) => void;
}

export const ParameterFields = ({ fields, values, errors, disabled, onChange }: ParameterFieldsProps) => (
  <ParamEditor>
    {fields.map((field) => (
      <ParameterField
        key={field.id}
        field={field}
        value={values[field.id]}
        error={errors?.[field.id]}
        disabled={disabled}
        onChange={(value) => onChange(field.id, value)}
      />
    ))}
  </ParamEditor>
);
