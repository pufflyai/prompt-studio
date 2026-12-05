import { GanttChart } from "@pstdio/ui-core/visualizations";
import { useState } from "react";
import { galleryMilestones, galleryTasks } from "./visualization-data";
export const GanttDemo = () => {
  const [selectedId, setSelectedId] = useState<string>();
  return (
    <GanttChart
      tasks={galleryTasks}
      milestones={galleryMilestones}
      ariaLabel="Project forecast with dependencies"
      formatValue={(value) => `${value}h`}
      now={0}
      selectedId={selectedId}
      onSelect={setSelectedId}
    />
  );
};
