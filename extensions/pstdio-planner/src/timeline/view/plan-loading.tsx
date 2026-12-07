import { type HostStorage, HostStorageProvider } from "@pstdio/ui";
import { PlanHeader } from "./plan-header";
import "./planner-timeline.css";

// Loading controls must never initialize or overwrite the person's saved view.
const loadingStorage: HostStorage = { getItem: () => null, setItem: () => {} };
const loadingData = { storageKey: "planner-timeline-loading", attributes: [], rows: [] };

interface PlanLoadingProps {
  t: (key: string, fallback?: string) => string;
}

export function PlanLoading(props: PlanLoadingProps) {
  const { t } = props;
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, minWidth: 0 }}>
      <fieldset disabled className="planner-loading-header">
        <HostStorageProvider storage={loadingStorage}>
          <PlanHeader data={loadingData} search="" onSearchChange={() => {}} resultLabel="" />
        </HostStorageProvider>
      </fieldset>
      <PlanLoadingBody t={t} />
    </div>
  );
}

export function PlanLoadingBody({ t }: PlanLoadingProps) {
  return (
    <section className="planner-loading-body" aria-label={t("timeline.loading", "Loading timeline")} aria-busy="true">
      <div aria-hidden="true" className="planner-loading-dates">
        {[0, 1, 2].map((row) => (
          <div key={row} className="planner-loading-block" style={{ height: "0.75rem" }} />
        ))}
      </div>
      <div aria-hidden="true" className="planner-loading-columns">
        {[0, 1, 2].map((column) => (
          <div
            key={column}
            style={{
              display: "flex",
              flexDirection: "column",
              flex: "1",
              minWidth: "calc(var(--ui-spacing) * 64)",
              gap: "var(--pstdio-space-xl)",
            }}
          >
            <div className="planner-loading-block" style={{ height: "1rem", width: "8rem" }} />
            {[0, 1, 2].map((row) => (
              <div key={row} className="planner-loading-block" style={{ height: "7rem" }} />
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}
