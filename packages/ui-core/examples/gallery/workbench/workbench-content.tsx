import { Badge, Button, EmptyState, Input } from "@pstdio/ui-core/components";
import { RichTextEditor } from "@pstdio/ui-core/rich-text";
import { EventTimeline } from "@pstdio/ui-core/timeline";
import {
  ToolbarSpacer,
  WorkbenchBody,
  WorkbenchDocument,
  WorkbenchIconButton,
  WorkbenchLog,
  WorkbenchScroll,
  WorkbenchToolbar,
} from "@pstdio/ui-core/workbench";
import { Play, Trash2 } from "lucide-react";
import type { Resource } from "./workbench-model";

export const NoteView = ({
  resource,
  onChange,
  onOpenChecklist,
  onTitleChange,
}: {
  resource: Resource;
  onChange: (text: string) => void;
  onOpenChecklist: () => void;
  onTitleChange?: (title: string) => void;
}) => (
  <WorkbenchDocument label={`${resource.title} content`}>
    {onTitleChange && (
      <Input
        aria-label="Note title"
        value={resource.title === "Untitled note" ? "" : resource.title}
        placeholder="Untitled note"
        onChange={(event) => onTitleChange(event.currentTarget.value)}
      />
    )}
    <RichTextEditor label={resource.title} value={resource.text ?? ""} onChange={onChange} />
    {resource.id === "release" && (
      <Button data-variant="ghost" onClick={onOpenChecklist}>
        Open release checklist in Side
      </Button>
    )}
  </WorkbenchDocument>
);

export const ActivityView = ({ now }: { now: number }) => (
  <WorkbenchDocument label="Review history">
    <EventTimeline
      label="Release activity"
      now={now}
      events={[
        { id: "created", time: now - 60 * 60_000, title: "Jordan opened the release review" },
        { id: "note", time: now - 38 * 60_000, title: "Release notes were updated" },
        { id: "checks", time: now - 5 * 60_000, title: "Theme and keyboard checks passed" },
      ]}
    />
  </WorkbenchDocument>
);

export const OutputView = ({ lines, onRun, onClear }: { lines: string[]; onRun: () => void; onClear: () => void }) => (
  <WorkbenchBody
    header={
      <WorkbenchToolbar bordered>
        <span>Validation</span>
        <Badge tone="outline">Preview</Badge>
        <ToolbarSpacer />
        <WorkbenchIconButton aria-label="Run checks" onClick={onRun}>
          <Play aria-hidden="true" />
        </WorkbenchIconButton>
        <WorkbenchIconButton aria-label="Clear output" onClick={onClear}>
          <Trash2 aria-hidden="true" />
        </WorkbenchIconButton>
      </WorkbenchToolbar>
    }
  >
    <WorkbenchScroll label="Validation output">
      {lines.length ? <WorkbenchLog lines={lines} /> : <EmptyState>No output yet.</EmptyState>}
    </WorkbenchScroll>
  </WorkbenchBody>
);
