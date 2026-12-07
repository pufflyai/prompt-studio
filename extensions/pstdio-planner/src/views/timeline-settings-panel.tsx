import { defineExtensionView, type GuestHost } from "@pstdio/sdk/extensions";
import { EmptyState, ListRow, ScrollArea, SimpleCard, TagEditorHeading } from "@pstdio/ui";
import { Button } from "@ui-sdk/react/button";
import { CalendarDays, Pencil, Plus } from "lucide-react";
import { useState } from "react";
import { plannerSchemaChanged } from "../events";
import { PlanCreationDialog, type PlanEditor } from "../timeline/view/plan-creation-dialog";
import { createPlanClient } from "../timeline/view/use-plan";
import { usePlannerQuery } from "../timeline/view/use-planner-query";
import { renderTicketRoot } from "./view-root";
import "./planner-view.css";

interface SettingsReadErrorProps {
  message: string;
  onRetry: () => void;
}

function SettingsReadError(props: SettingsReadErrorProps) {
  const { message, onRetry } = props;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-lg)", alignItems: "start" }}>
      <p role="alert" className="planner-view-error">
        {message}
      </p>
      <Button data-size="sm" data-variant="outline" onClick={onRetry}>
        Retry
      </Button>
    </div>
  );
}

export function TimelineSettings({ host }: { host: GuestHost }) {
  const [client] = useState(() => createPlanClient(host));
  const [editor, setEditor] = useState<PlanEditor>();
  const { value, error, retry } = usePlannerQuery(
    client,
    client.commands["timeline.settings.read"].query(undefined, { events: [plannerSchemaChanged] }),
  );
  return (
    <ScrollArea style={{ height: "100%", minHeight: 0 }}>
      <div className="planner-settings-page">
        {error ? <SettingsReadError message={String(error)} onRetry={retry} /> : null}
        {value ? (
          <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xs)" }}>
            <div className="planner-settings-collection-header">
              <TagEditorHeading>Milestones</TagEditorHeading>
            </div>
            <SimpleCard style={{ overflow: "hidden" }}>
              {value.deadlines.map((deadline) => (
                <ListRow
                  key={deadline.id}
                  variant="full-width"
                  role="button"
                  className="planner-milestone-setting"
                  label={deadline.name ?? deadline.date}
                  description={deadline.name ? deadline.date : undefined}
                  icon={<CalendarDays size={14} aria-hidden="true" />}
                  endContent={<Pencil size={14} aria-hidden="true" />}
                  onActivate={() => setEditor({ kind: "deadline", deadline })}
                />
              ))}
              {value.deadlines.length ? null : (
                <EmptyState title="No milestones" size="sm" style={{ paddingBlock: "var(--pstdio-space-sm)" }} />
              )}
              <ListRow
                variant="full-width"
                role="button"
                className="planner-milestone-setting"
                label="Add milestone"
                icon={<Plus size={14} aria-hidden="true" />}
                onActivate={() => setEditor({ kind: "deadline" })}
              />
            </SimpleCard>
          </div>
        ) : null}
        {!value && !error ? (
          <div role="status" aria-label="Loading settings" className="planner-settings-skeleton">
            {[0, 1, 2, 3].map((id) => (
              <div key={id} aria-hidden="true" />
            ))}
          </div>
        ) : null}
      </div>
      {editor ? (
        <PlanCreationDialog
          editor={editor}
          client={client}
          onDone={() => setEditor((current) => (current === editor ? undefined : current))}
        />
      ) : null}
    </ScrollArea>
  );
}

export default defineExtensionView({
  render({ mount, host }) {
    return renderTicketRoot(mount, <TimelineSettings host={host} />);
  },
});
