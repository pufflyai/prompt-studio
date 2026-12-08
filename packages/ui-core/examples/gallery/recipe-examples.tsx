import { type CalendarEvent, ScheduleCalendar } from "@pstdio/ui-core/calendar";
import { type CanvasShape, DiagramCanvas } from "@pstdio/ui-core/canvas";
import { Checkbox, CheckboxIndicator, Field, FieldLabel } from "@pstdio/ui-core/components";
import { FileIcon, Icon, IconThemeProvider } from "@pstdio/ui-core/icons";
import { type WorkflowConnection, WorkflowEditor, type WorkflowNode } from "@pstdio/ui-core/workflow";
import { BookOpen, Braces, Code2, FileText, FolderOpen, SearchCheck } from "lucide-react";
import { useState } from "react";

const alternativeIcons = {
  glyphs: {
    search: SearchCheck,
    file: FileText,
    folder: FolderOpen,
    markdown: BookOpen,
    typescript: Code2,
    package: Braces,
  },
  files: { "package.json": "package" },
  extensions: { md: "markdown", ts: "typescript" },
};

export const IconsExample = () => {
  const [alternate, setAlternate] = useState(true);
  return (
    <IconThemeProvider theme={alternate ? alternativeIcons : {}}>
      <Field>
        <FieldLabel>Use project icons</FieldLabel>
        <Checkbox checked={alternate} onCheckedChange={(checked) => setAlternate(checked === true)}>
          <CheckboxIndicator />
        </Checkbox>
      </Field>
      <ul className="pstdio-icon-list">
        <li>
          <Icon name="search" label="Search" size="large" tone="primary" /> Search action
        </li>
        <li>
          <FileIcon path="src" directory label="Folder" /> src
        </li>
        <li>
          <FileIcon path="src/index.ts" label="TypeScript file" /> index.ts
        </li>
        <li>
          <FileIcon path="release.md" label="Document" /> release.md
        </li>
        <li>
          <FileIcon path="package.json" label="Package manifest" /> package.json
        </li>
      </ul>
    </IconThemeProvider>
  );
};

const calendarEvents = [
  { id: "planning", date: "2026-12-07", title: "Release planning", startTime: "09:00", endTime: "10:00" },
  { id: "pair", date: "2026-12-07", title: "Pair review", startTime: "13:00", endTime: "15:00" },
  {
    id: "release",
    date: "2026-12-08",
    title: "Release checkpoint",
    startTime: "09:30",
    endTime: "11:00",
    detail: "Studio",
  },
  { id: "focus", date: "2026-12-08", title: "Focus time", category: "focus", startTime: "11:00", endTime: "13:00" },
  { id: "freeze", date: "2026-12-09", title: "Release freeze", category: "away" },
  { id: "design", date: "2026-12-09", title: "Design review", startTime: "10:00", endTime: "11:30", detail: "Studio" },
  {
    id: "feedback",
    date: "2026-12-09",
    title: "Read feedback",
    category: "focus",
    startTime: "11:00",
    endTime: "12:00",
  },
  { id: "validation", date: "2026-12-10", title: "Validation handoff", startTime: "11:00", endTime: "12:30" },
  {
    id: "recording",
    date: "2026-12-10",
    title: "Out of office",
    category: "away",
    startTime: "14:00",
    endTime: "16:00",
  },
  { id: "ship", date: "2026-12-11", title: "Ship release notes" },
  { id: "retro", date: "2026-12-11", title: "Retrospective", startTime: "13:00", endTime: "14:00" },
] as const;
export const CalendarExample = ({ view = "week" }: { view?: "week" | "month" }) => {
  const [events, setEvents] = useState<CalendarEvent[]>([...calendarEvents]);
  return (
    <ScheduleCalendar workWeek events={events} onEventsChange={setEvents} defaultDate="2026-12-09" defaultView={view} />
  );
};

const initialShapes: CanvasShape[] = [
  { id: "cover", kind: "rectangle", label: "Cover", x: 30, y: 30, width: 144, height: 100, fill: "#527fd7" },
  { id: "mark", kind: "ellipse", label: "Accent", x: 156, y: 88, width: 90, height: 90, fill: "#82a06c" },
  { id: "title", kind: "text", label: "Studio draft", x: 88, y: 148, width: 130, height: 40, fill: "#527fd7" },
];
export const DrawingCanvasExample = ({ empty = false }: { empty?: boolean }) => {
  const [shapes, setShapes] = useState(empty ? [] : initialShapes);
  return <DiagramCanvas shapes={shapes} onChange={setShapes} />;
};

const workflowNodes: WorkflowNode[] = [
  { id: "request", title: "Release requested", kind: "trigger", x: 24, y: 26 },
  { id: "check", title: "Validate draft", kind: "tool", x: 228, y: 26 },
  { id: "summary", title: "Summarize changes", kind: "model", x: 24, y: 166 },
  { id: "handoff", title: "Prepare handoff", kind: "action", x: 228, y: 166 },
];
export const WorkflowExample = () => {
  const [nodes, setNodes] = useState(workflowNodes);
  const [edges, setEdges] = useState<WorkflowConnection[]>([
    { from: "request", to: "check" },
    { from: "check", to: "summary" },
  ]);
  return <WorkflowEditor nodes={nodes} onNodesChange={setNodes} connections={edges} onChange={setEdges} />;
};
