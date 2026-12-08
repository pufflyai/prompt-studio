/** @jsxImportSource @emotion/react */
import { IconButtonTooltip, Popover, PopoverContent, PopoverTrigger, SessionChoice } from "@pstdio/ui-core/components";
import { ArrowUpRight, GitBranch } from "lucide-react";
import { useState } from "react";
import { row, stack } from "./layout";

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
export const SampleSessionControls = () => {
  const [agent, setAgent] = useState("Codex");
  const [mode, setMode] = useState("Review");
  return (
    <>
      <SessionChoice label="Agent" outlined value={agent} options={["Codex", "Claude"]} onChange={setAgent} />
      <SessionChoice label="Mode" value={mode} options={["Review", "Implement", "Plan"]} onChange={setMode} />
    </>
  );
};
