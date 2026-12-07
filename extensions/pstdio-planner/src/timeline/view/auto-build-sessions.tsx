import { EmptyState } from "@pstdio/ui";
import type { AutoBuildButtonProps } from "./auto-build-button";
import { AutoBuildSessionRow } from "./auto-build-session-row";
import "./planner-timeline.css";

interface AutoBuildSessionsProps
  extends Pick<AutoBuildButtonProps, "sessions" | "running" | "capacity" | "onOpenSession" | "t"> {}

export function AutoBuildSessions(props: AutoBuildSessionsProps) {
  const { sessions, running, capacity, onOpenSession, t } = props;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "var(--pstdio-space-xs)" }}>
      <span className="planner-timeline-caption">
        {t("timeline.autoBuild.agents", "Agents")} ({running} {t("timeline.autoBuild.capacity", "of")} {capacity})
      </span>
      {sessions.map((session) => (
        <AutoBuildSessionRow key={session.id} session={session} onOpen={onOpenSession} />
      ))}
      {sessions.length === 0 ? <EmptyState size="sm" title={t("timeline.autoBuild.noSessions", "No agents")} /> : null}
    </div>
  );
}
