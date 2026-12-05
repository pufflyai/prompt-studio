/** @jsxImportSource @emotion/react */
import { Button, ClosableTabs } from "@pstdio/ui-core/components";
import { Clock, FileText, Settings } from "lucide-react";
import { useRef, useState } from "react";
import { muted, Sample, stack } from "./layout";

const initialTabs = [
  { id: "overview", title: "Overview", icon: <FileText aria-hidden="true" />, content: "Project summary" },
  { id: "activity", title: "Activity", icon: <Clock aria-hidden="true" />, content: "Recent activity" },
  { id: "settings", title: "Settings", icon: <Settings aria-hidden="true" />, content: "Project settings" },
];

export const ClosableTabsExample = () => {
  const [tabs, setTabs] = useState(initialTabs);
  const [selected, setSelected] = useState<string | null>(initialTabs[0].id);
  const restore = useRef<HTMLButtonElement>(null);

  return (
    <Sample title="Closable tabs">
      <div css={stack}>
        <ClosableTabs
          tabs={tabs}
          value={selected}
          onValueChange={setSelected}
          onClose={(id) => {
            const index = tabs.findIndex((tab) => tab.id === id);
            if (selected === id) setSelected(tabs[index + 1]?.id ?? tabs[index - 1]?.id ?? null);
            setTabs((open) => open.filter((tab) => tab.id !== id));
          }}
          empty={<p css={muted}>No open tabs.</p>}
          focusWhenEmpty={() => restore.current}
        />
        <Button
          ref={restore}
          css={{ justifySelf: "start" }}
          onClick={() => {
            setTabs(initialTabs);
            setSelected(initialTabs[0].id);
          }}
        >
          Restore tabs
        </Button>
      </div>
    </Sample>
  );
};
