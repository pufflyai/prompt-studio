/** @jsxImportSource @emotion/react */
import { NavigationTree } from "@pstdio/ui-core/components";
import { FileText } from "lucide-react";
import { useState } from "react";
import { muted } from "../layout";

const pages = [
  { value: "overview", label: "Overview" },
  { value: "release", label: "Release notes" },
  { value: "changelog", label: "Changelog" },
].map((page) => ({ ...page, icon: <FileText aria-hidden="true" /> }));

export const ReorderableTree = () => {
  const [selected, setSelected] = useState("overview");
  return (
    <>
      <NavigationTree label="Pinned pages" items={pages} value={selected} onSelect={setSelected} reorderable flat />
      <p css={muted}>Drag a page or use Alt+↑ or Alt+↓.</p>
    </>
  );
};
