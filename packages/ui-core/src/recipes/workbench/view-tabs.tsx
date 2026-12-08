import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import type { ReactNode } from "react";

interface ViewTab {
  value: string;
  label: string;
  icon?: ReactNode;
  content: ReactNode;
}

export const WorkbenchViewTabs = ({
  label,
  tabs,
  value,
  onValueChange,
}: {
  label: string;
  tabs: readonly ViewTab[];
  value: string;
  onValueChange: (value: string) => void;
}) => (
  <Tabs value={value} onValueChange={(next) => next && onValueChange(next)}>
    <div data-tab-tray>
      <TabsList aria-label={label}>
        {tabs.map(({ value, label, icon }) => (
          <TabsTab key={value} value={value}>
            {icon}
            {label}
          </TabsTab>
        ))}
      </TabsList>
    </div>
    {tabs.map(({ value, content }) => (
      <TabsPanel key={value} value={value} keepMounted>
        {content}
      </TabsPanel>
    ))}
  </Tabs>
);
