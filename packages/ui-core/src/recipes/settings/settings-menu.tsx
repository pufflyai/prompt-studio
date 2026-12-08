import { Button } from "@ui-sdk/react/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIcon,
  SelectTrigger,
  SelectValue,
  SelectValueIcon,
} from "@ui-sdk/react/select";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import { type ReactNode, useId } from "react";

type SettingControl =
  | { type: "boolean"; value: boolean; onChange: (value: boolean) => void }
  | {
      type: "selection";
      value: string;
      options: readonly { value: string; label: string; icon?: ReactNode }[];
      onChange: (value: string) => void;
    }
  | { type: "action"; value: string; actionLabel: string; onActivate: () => void };

export type SettingsMenuField = SettingControl & {
  id: string;
  label: string;
  description?: ReactNode;
  disabled?: boolean;
};

export interface SettingsMenuProps {
  title?: string;
  description?: string;
  groups: readonly { id: string; title: string; fields: readonly SettingsMenuField[] }[];
}

const SettingRow = ({ field }: { field: SettingsMenuField }) => {
  const id = useId();
  const controlProps = {
    id,
    "aria-describedby": field.description ? `${id}-description` : undefined,
    disabled: field.disabled,
  };

  return (
    <div className="pstdio-setting-row" data-kind={field.type}>
      <div>
        <label htmlFor={id}>{field.label}</label>
        {field.description && (
          <div id={`${id}-description`} className="pstdio-setting-description">
            {field.description}
          </div>
        )}
      </div>
      <div className="pstdio-setting-control">
        {field.type === "boolean" && (
          <Switch {...controlProps} checked={field.value} onCheckedChange={field.onChange}>
            <SwitchThumb />
          </Switch>
        )}
        {field.type === "selection" && (
          <Select
            value={field.value}
            disabled={field.disabled}
            onValueChange={(value) => {
              if (value !== null) field.onChange(value);
            }}
          >
            <SelectTrigger {...controlProps} aria-label={field.label}>
              <SelectValueIcon />
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {field.options.map(({ value, label, icon }) => (
                <SelectItem key={value} value={value} label={label}>
                  {icon && <SelectItemIcon>{icon}</SelectItemIcon>}
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {field.type === "action" && (
          <>
            <code title={field.value}>{field.value}</code>
            <Button
              {...controlProps}
              aria-label={`${field.actionLabel} ${field.label.toLowerCase()}`}
              onClick={field.onActivate}
            >
              {field.actionLabel}
            </Button>
          </>
        )}
      </div>
    </div>
  );
};

export const SettingsMenu = ({ title, description, groups }: SettingsMenuProps) => (
  <div className="pstdio-settings-menu">
    {(title || description) && (
      <header>
        {title && <h1>{title}</h1>}
        {description && <p>{description}</p>}
      </header>
    )}
    {groups.map((group) => (
      <section key={group.id} aria-label={group.title}>
        <h2>{group.title}</h2>
        {group.fields.map((field) => (
          <SettingRow key={field.id} field={field} />
        ))}
      </section>
    ))}
  </div>
);
