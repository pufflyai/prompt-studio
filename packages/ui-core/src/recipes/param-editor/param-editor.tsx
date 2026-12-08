import { Field, FieldGroup, FieldLabel } from "@ui-sdk/react/field";
import { type ComponentProps, type ReactNode, useId } from "react";
import { ColorEditor } from "../../components/color-editor";
import { DatePickerControl } from "./date-picker-control";

export const ParamEditor = ({ children }: { children: ReactNode }) => (
  <div className="pstdio-param-editor">{children}</div>
);

interface ParamEditorGroupProps {
  label: string;
  columns?: 1 | 2;
  children: ReactNode;
}

export const ParamEditorGroup = ({ label, columns = 1, children }: ParamEditorGroupProps) => {
  const id = useId();
  return (
    <section className="pstdio-param-group" aria-labelledby={id}>
      <h3 id={id}>{label}</h3>
      <FieldGroup data-columns={columns}>{children}</FieldGroup>
    </section>
  );
};

interface ParamEditorFieldProps {
  label: string;
  layout?: "inline" | "stacked";
  controlId?: string;
  children: ReactNode;
}

export const ParamEditorField = ({ label, layout = "inline", controlId, children }: ParamEditorFieldProps) => (
  <Field className="pstdio-param-field" data-layout={layout} data-pstdio-density="xs">
    <FieldLabel htmlFor={controlId}>{label}</FieldLabel>
    {children}
  </Field>
);

export const ParamEditorColorField = (props: Omit<ComponentProps<typeof ColorEditor>, "inputId">) => {
  const id = useId();
  return (
    <ParamEditorField label={props.label} controlId={id}>
      <ColorEditor {...props} inputId={id} />
    </ParamEditorField>
  );
};

export const ParamEditorDateField = ({
  label,
  ...props
}: Omit<ComponentProps<typeof DatePickerControl>, "inputId"> & { label: string }) => {
  const id = useId();
  return (
    <ParamEditorField label={label} controlId={id}>
      <DatePickerControl {...props} inputId={id} />
    </ParamEditorField>
  );
};
