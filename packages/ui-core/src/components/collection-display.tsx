/** @jsxImportSource @emotion/react */
import { css } from "@emotion/react";
import { Label } from "@ui-sdk/react/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectItemIcon,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/react/select";
import { Switch, SwitchThumb } from "@ui-sdk/react/switch";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Badge, muted, row } from "./layout";

const section = css({ padding: "var(--pstdio-space-md)", display: "grid", gap: "var(--ui-spacing)" });
const displayRow = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: "var(--ui-spacing)",
  minBlockSize: "var(--pstdio-control-height-compact)",
  fontSize: "var(--pstdio-font-small)",
});

export const TableDisplayPanel = ({ display, columns }: { display: ReactNode; columns: ReactNode }) => (
  <div className="pstdio-table-display-panel">
    <div>{display}</div>
    <div>{columns}</div>
  </div>
);

export const DisplaySection = ({ title, count, children }: { title: string; count?: string; children?: ReactNode }) => (
  <div css={section}>
    <div css={[row, muted, { justifyContent: "space-between", fontSize: "var(--pstdio-font-label)" }]}>
      <span>{title.toUpperCase()}</span>
      {count && <Badge>{count}</Badge>}
    </div>
    {children}
  </div>
);

export const DisplaySwitch = ({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) => (
  <Label css={displayRow}>
    <span>{label}</span>
    <Switch checked={checked} onCheckedChange={onChange}>
      <SwitchThumb />
    </Switch>
  </Label>
);

export const DisplayChoice = <T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; icon?: LucideIcon }[];
  onChange: (value: T) => void;
}) => (
  <Select
    value={value}
    onValueChange={(next) => {
      const option = options.find((entry) => entry.value === next);
      if (option) onChange(option.value);
    }}
  >
    <div css={displayRow}>
      <SelectLabel>{label}</SelectLabel>
      <SelectTrigger
        css={{
          blockSize: "var(--pstdio-control-height-compact)",
          minInlineSize: "var(--pstdio-select-width)",
          fontSize: "inherit",
        }}
      >
        <SelectValue />
      </SelectTrigger>
    </div>
    <SelectContent>
      {options.map(({ value, label, icon: Icon }) => (
        <SelectItem key={value} value={value} label={label}>
          {Icon && (
            <SelectItemIcon>
              <Icon aria-hidden="true" data-pstdio-icon="small" />
            </SelectItemIcon>
          )}
          {label}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);
