import { Button, Progress, ProgressIndicator, ProgressTrack } from "@pstdio/ui-core/components";
import { ArrowUpRight } from "lucide-react";
import { type Issue, stages } from "./zipline-data";

export const ZiplineDashboard = ({ issues, onOpen }: { issues: Issue[]; onOpen: (id: string) => void }) => {
  const open = issues.filter((issue) => issue.stage !== "Done");
  const complete = issues.length - open.length;
  const percent = issues.length ? Math.round((100 * complete) / issues.length) : 0;
  const owners = new Map<string, number>();
  for (const issue of open) owners.set(issue.owner, (owners.get(issue.owner) ?? 0) + 1);
  const priority = open.filter((issue) => issue.priority === "High");
  return (
    <div className="zip-dashboard">
      <section className="zip-progress" aria-label="Release progress">
        <h2>Release progress</h2>
        <strong>
          {percent}
          <small>%</small>
        </strong>
        <Progress aria-label="Release completion" value={percent}>
          <ProgressTrack>
            <ProgressIndicator />
          </ProgressTrack>
        </Progress>
        <p>
          {complete} of {issues.length} complete
        </p>
        <dl>
          {stages.map(({ id, label }) => (
            <div key={id}>
              <dt>{label}</dt>
              <dd>{issues.filter((i) => i.stage === id).length}</dd>
            </div>
          ))}
        </dl>
      </section>
      <section className="zip-load" aria-label="Open by assignee">
        <h2>Open by assignee</h2>
        {[...owners]
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
          .map(([owner, count]) => (
            <div key={owner}>
              <span>{owner}</span>
              <b>{count}</b>
              <Progress aria-label={`Share of open issues for ${owner}`} value={(100 * count) / open.length}>
                <ProgressTrack>
                  <ProgressIndicator />
                </ProgressTrack>
              </Progress>
            </div>
          ))}
        {!open.length && <p>No open issues.</p>}
      </section>
      <section className="zip-priority" aria-label="High priority">
        <h2>High priority</h2>
        {priority.map((i) => (
          <Button data-variant="ghost" key={i.id} onClick={() => onOpen(i.id)}>
            <small>{i.id}</small>
            <strong>{i.title}</strong>
            <span>{i.owner}</span>
            <ArrowUpRight size={14} />
          </Button>
        ))}
        {!priority.length && <p>No open high-priority issues.</p>}
      </section>
    </div>
  );
};
