/** @jsxImportSource @emotion/react */
import { ReorderableTabs } from "@pstdio/ui-core/components";
import { useState } from "react";
import { muted, Sample, stack } from "./layout";

const documents = [
  { id: "readme", title: "Readme", content: "Package overview" },
  { id: "changes", title: "Changes", content: "Unpublished changes" },
  { id: "checks", title: "Checks", content: "Validation results" },
];

export const ReorderableTabsExample = () => {
  const [tabs, setTabs] = useState(documents);
  const [selected, setSelected] = useState<string | null>(documents[0].id);

  return (
    <Sample title="Reorderable tabs">
      <div css={stack}>
        <ReorderableTabs tabs={tabs} value={selected} onValueChange={setSelected} onReorder={setTabs} />
        <p css={muted}>Drag a tab or press Alt + ← or → to reorder it.</p>
      </div>
    </Sample>
  );
};
