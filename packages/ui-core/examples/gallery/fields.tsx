/** @jsxImportSource @emotion/react */
import {
  Checkbox,
  CheckboxIndicator,
  ColorEditor,
  Field,
  FieldLabel,
  IconButtonTooltip,
  Input,
  Label,
  NumberInput,
  NumberInputControl,
  NumberInputDecrement,
  NumberInputGroup,
  NumberInputIncrement,
  ParamEditorField,
  Select,
  SelectContent,
  SelectItem,
  SelectItemIcon,
  SelectLabel,
  SelectTrigger,
  SelectValue,
  SelectValueIcon,
  Slider,
  SliderControl,
  SliderIndicator,
  SliderThumb,
  SliderTrack,
  SliderValue,
  Switch,
  SwitchThumb,
  Textarea,
} from "@pstdio/ui-core/components";
import { type LucideIcon, Minus, Plus } from "lucide-react";
import { row, stack } from "./layout";

interface NumericExampleProps {
  label: string;
  initial?: number;
  min?: number;
  max?: number;
  step?: number;
  density?: "2xs" | "xs" | "sm" | "md" | "lg";
}

export const NumericExample = ({ label, initial = 50, min = 0, max = 100, step = 1, density }: NumericExampleProps) => (
  <Field data-pstdio-density={density}>
    <FieldLabel>{label}</FieldLabel>
    <NumberInput defaultValue={initial} min={min} max={max} step={step}>
      <NumberInputGroup>
        <IconButtonTooltip label={`Decrease ${label}`}>
          <NumberInputDecrement>
            <Minus aria-hidden="true" />
          </NumberInputDecrement>
        </IconButtonTooltip>
        <NumberInputControl />
        <IconButtonTooltip label={`Increase ${label}`}>
          <NumberInputIncrement>
            <Plus aria-hidden="true" />
          </NumberInputIncrement>
        </IconButtonTooltip>
      </NumberInputGroup>
    </NumberInput>
  </Field>
);

export const SliderExample = ({ label, initial }: { label: string; initial: number | [number, number] }) => (
  <Field>
    <FieldLabel>{label}</FieldLabel>
    <Slider defaultValue={initial} min={0} max={100}>
      <SliderValue />
      <SliderControl>
        <SliderTrack>
          <SliderIndicator />
          {typeof initial === "number" ? (
            <SliderThumb />
          ) : (
            <>
              <SliderThumb index={0} aria-label="Minimum" />
              <SliderThumb index={1} aria-label="Maximum" />
            </>
          )}
        </SliderTrack>
      </SliderControl>
    </Slider>
  </Field>
);

export const ColorExample = ({ label }: { label: string }) => (
  <div css={[row, { justifyContent: "space-between" }]}>
    <span>{label}</span>
    <ColorEditor defaultValue="#0C8CE9" label={label} />
  </div>
);

interface ChoiceItemsProps {
  values: readonly string[];
  icons?: Readonly<Record<string, LucideIcon>>;
}

export const ChoiceItems = ({ values, icons }: ChoiceItemsProps) =>
  values.map((value) => {
    const Icon = icons?.[value];
    return (
      <SelectItem key={value} value={value} label={value}>
        {Icon && (
          <SelectItemIcon>
            <Icon aria-hidden="true" />
          </SelectItemIcon>
        )}
        {value}
      </SelectItem>
    );
  });

export const Choice = ({
  label,
  values,
  icons,
  onValueChange,
  inline,
}: ChoiceItemsProps & {
  label: string;
  onValueChange?: (value: string | null) => void;
  inline?: boolean;
}) => {
  const trigger = (
    <SelectTrigger>
      {icons && <SelectValueIcon />}
      <SelectValue />
    </SelectTrigger>
  );
  return (
    <Select defaultValue={values[0]} onValueChange={onValueChange}>
      {inline ? (
        <ParamEditorField label={label}>{trigger}</ParamEditorField>
      ) : (
        <div css={stack}>
          <SelectLabel>{label}</SelectLabel>
          {trigger}
        </div>
      )}
      <SelectContent>
        <ChoiceItems values={values} icons={icons} />
      </SelectContent>
    </Select>
  );
};

export const TextField = ({ label, initial }: { label: string; initial?: string }) => (
  <Field>
    <FieldLabel>{label}</FieldLabel>
    <Input defaultValue={initial} />
  </Field>
);

export const NotesField = ({ label, initial }: { label: string; initial?: string }) => (
  <Field>
    <FieldLabel>{label}</FieldLabel>
    <Textarea defaultValue={initial} rows={1} placeholder="Write a note…" />
  </Field>
);

export const Check = ({ label, enabled }: { label: string; enabled?: boolean }) => (
  <Label css={row}>
    <Checkbox defaultChecked={enabled}>
      <CheckboxIndicator />
    </Checkbox>
    {label}
  </Label>
);

export const SwitchField = ({ label, enabled }: { label: string; enabled?: boolean }) => (
  <Label css={row}>
    <Switch defaultChecked={enabled}>
      <SwitchThumb />
    </Switch>
    {label}
  </Label>
);
