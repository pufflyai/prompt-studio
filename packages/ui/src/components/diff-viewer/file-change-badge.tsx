import type { CSSProperties } from "react";
import "./diff-viewer.css";

const changeLabels: Record<string, string> = {
  added: "A",
  copied: "C",
  deleted: "D",
  modified: "M",
  permissionChange: "M",
  renamed: "R",
};

const changeColors: Record<string, string> = {
  added: "green",
  copied: "purple",
  deleted: "red",
  modified: "blue",
  permissionChange: "yellow",
  renamed: "orange",
};

export const FileChangeBadge = (props: { change: string }) => {
  const { change } = props;
  const palette = changeColors[change] ?? "gray";

  return (
    <span
      className="pstdio-diff-change-badge"
      data-change={change}
      style={{ "--pstdio-diff-badge-color": `var(--pstdio-tag-${palette})` } as CSSProperties}
    >
      {changeLabels[change] ?? change}
    </span>
  );
};
