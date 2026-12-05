/** @jsxImportSource @emotion/react */
import {
  IconButtonTooltip,
  Menu,
  MenuContent,
  MenuItemIndicator,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@pstdio/ui-core/components";
import { ArrowUpRight, Check, ChevronDown, GitBranch, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { row, stack } from "./layout";

export const SessionChoice = ({
  icon: Icon,
  label,
  outlined,
  value,
  options,
  onChange,
}: {
  icon?: LucideIcon;
  label: string;
  outlined?: boolean;
  value: string;
  options: readonly string[];
  onChange: (choice: string) => void;
}) => (
  <Menu>
    <MenuTrigger
      className="pstdio-action-quiet"
      data-outlined={outlined || undefined}
      aria-label={`${label}: ${value}`}
    >
      {Icon && <Icon aria-hidden="true" />}
      {value}
      {Icon && <ChevronDown aria-hidden="true" />}
    </MenuTrigger>
    <MenuContent>
      <MenuRadioGroup value={value} onValueChange={onChange}>
        {options.map((choice) => (
          <MenuRadioItem key={choice} value={choice} label={choice} closeOnSelect>
            <MenuItemIndicator keepMounted>
              <Check aria-hidden="true" />
            </MenuItemIndicator>
            {choice}
          </MenuRadioItem>
        ))}
      </MenuRadioGroup>
    </MenuContent>
  </Menu>
);

const workspaceBranches = ["main", "release/ui-core"];

export const WorkspaceBar = () => {
  const [branch, setBranch] = useState(workspaceBranches[0]);
  return (
    <div css={[row, { paddingInline: "var(--ui-spacing)", gap: "var(--ui-spacing)" }]}>
      <SessionChoice
        icon={GitBranch}
        label="Workspace branch"
        value={branch}
        options={workspaceBranches}
        onChange={setBranch}
      />
      <Popover>
        <IconButtonTooltip label="Open workspace">
          <PopoverTrigger className="pstdio-action-quiet">
            <ArrowUpRight aria-hidden="true" />
          </PopoverTrigger>
        </IconButtonTooltip>
        <PopoverContent css={stack} side="top" align="end">
          <strong>Workspace changes</strong>
          <span>
            documentation/release-notes.md <span css={{ color: "var(--pstdio-fg-success)" }}>+12</span>
          </span>
          <span>
            packages/ui-core/src/theme.ts <span css={{ color: "var(--pstdio-fg-error)" }}>−3</span>
          </span>
        </PopoverContent>
      </Popover>
      <span title="12 additions" css={{ color: "var(--pstdio-fg-success)", fontSize: "var(--pstdio-font-caption)" }}>
        +12
      </span>
      <span title="3 deletions" css={{ color: "var(--pstdio-fg-error)", fontSize: "var(--pstdio-font-caption)" }}>
        −3
      </span>
    </div>
  );
};
