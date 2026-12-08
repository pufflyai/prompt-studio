import {
  Button,
  Dialog,
  DialogContent,
  DialogTitle,
  IconButton,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
  Separator,
  Textarea,
} from "@pstdio/ui-core/components";
import { moveKanbanItem } from "@pstdio/ui-core/kanban-renderer";
import { Workbench, WorkbenchScrollPanel } from "@pstdio/ui-core/workbench";
import { ArrowRight, X } from "lucide-react";
import { useState } from "react";
import { ZiplineCollection } from "./zipline-collection";
import { type Issue, initialIssues, stages } from "./zipline-data";

const IssueField = <T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly T[];
  onChange: (value: T) => void;
}) => (
  <Select
    value={value}
    onValueChange={(choice) => {
      const match = options.find((option) => option === choice);
      if (match) onChange(match);
    }}
  >
    <div className="studio-stack">
      <SelectLabel>{label}</SelectLabel>
      <SelectTrigger>
        <SelectValue />
      </SelectTrigger>
    </div>
    <SelectContent>
      {options.map((option) => (
        <SelectItem key={option} value={option}>
          {option}
        </SelectItem>
      ))}
    </SelectContent>
  </Select>
);
export const ZiplineApp = () => {
  const [issues, setIssues] = useState(initialIssues);
  const [selected, select] = useState(initialIssues[0].id);
  const [visible, show] = useState(false);
  const [create, newIssue] = useState(false);
  const [title, setTitle] = useState("");
  const [comment, setComment] = useState("");
  const [comments, discuss] = useState<Record<string, string[]>>({});
  const current = issues.find((i) => i.id === selected)!;
  const open = (id: string) => {
    select(id);
    show(true);
    setComment("");
  };
  const patch = (change: Partial<Issue>) =>
    setIssues((items) => items.map((i) => (i.id === selected ? { ...i, ...change } : i)));
  const add = () => {
    const id = `ZIP-${Math.max(...issues.map((i) => Number(i.id.split("-")[1]))) + 1}`;
    setIssues((items) => [
      ...items,
      {
        ...initialIssues[0],
        id,
        title: title.trim(),
        owner: "Ari Park",
        priority: "Medium",
        stage: "Backlog",
        summary: "",
      },
    ]);
    open(id);
    newIssue(false);
    setTitle("");
  };
  return (
    <>
      <Workbench
        label="Zipline workbench"
        main={
          <WorkbenchScrollPanel label="Issue tracker">
            <ZiplineCollection
              issues={issues}
              selected={selected}
              onOpen={open}
              onCreate={() => newIssue(true)}
              onMove={(id, stage, placement) => setIssues((items) => moveKanbanItem(items, id, stage, placement))}
            />
          </WorkbenchScrollPanel>
        }
        side={{
          label: "Side panel",
          size: 320,
          minSize: 220,
          visible,
          onVisibleChange: show,
          content: (
            <WorkbenchScrollPanel label="Issue inspector">
              <div className="studio-section">
                <div className="zip-inspector-id">
                  <span>{current.id}</span>
                  <IconButton aria-label="Close inspector" data-variant="ghost" onClick={() => show(false)}>
                    <X aria-hidden="true" />
                  </IconButton>
                </div>
                <h2>{current.title}</h2>
                <label className="studio-stack" htmlFor="issue-description">
                  Description
                  <Textarea
                    id="issue-description"
                    aria-label="Issue description"
                    value={current.summary}
                    onChange={(e) => patch({ summary: e.target.value })}
                  />
                </label>
                <IssueField
                  label="Issue status"
                  value={current.stage}
                  options={stages.map((s) => s.id)}
                  onChange={(stage) => patch({ stage })}
                />
                <IssueField
                  label="Priority"
                  value={current.priority}
                  options={["High", "Medium", "Low"] as const}
                  onChange={(priority) => patch({ priority })}
                />
                <IssueField
                  label="Assignee"
                  value={current.owner}
                  options={[...new Set(["Ari Park", ...initialIssues.map((i) => i.owner)])]}
                  onChange={(owner) => patch({ owner })}
                />
                <Separator />
                <h3>Discussion</h3>
                {comments[selected]?.map((text, i) => (
                  <p key={i}>
                    <strong>Ari</strong> · {text}
                  </p>
                ))}
                <form
                  className="studio-row"
                  onSubmit={(e) => {
                    e.preventDefault();
                    discuss((prev) => ({ ...prev, [selected]: [...(prev[selected] ?? []), comment.trim()] }));
                    setComment("");
                  }}
                >
                  <Input
                    aria-label="Comment"
                    placeholder="Add a comment"
                    value={comment}
                    onChange={(e) => setComment(e.target.value)}
                  />
                  <Button type="submit" disabled={!comment.trim()} aria-label="Post comment">
                    <ArrowRight size={14} />
                  </Button>
                </form>
              </div>
            </WorkbenchScrollPanel>
          ),
        }}
      />
      <Dialog open={create} onOpenChange={newIssue}>
        <DialogContent className="studio-compose">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <DialogTitle>New issue</DialogTitle>
            <label htmlFor="new-issue-title">
              Title
              <Input id="new-issue-title" autoFocus required value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <Button type="submit" disabled={!title.trim()}>
              Create issue
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
};
