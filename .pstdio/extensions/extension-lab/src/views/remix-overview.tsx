import { DashboardRenderer } from "@pstdio/ui/dashboard-renderer";
import { dashboardSources } from "../remix/dashboard-sources";
import { createRemixView, type RemixView, useRelease, Waiting } from "../remix/remix-root";

/** The dashboard from @pstdio/ui. It brings editing, drag, resize and settings; the page brings data and a place to save. */
const Overview = ({ remix }: { remix: RemixView }) => {
  const { data, error, refresh } = useRelease(remix);
  if (!data) return <Waiting error={error} onRetry={refresh} />;
  return (
    <DashboardRenderer
      title="Zipline 4.2"
      value={data.dashboard}
      sources={dashboardSources({ issues: data.issues, open: remix.open })}
      onChange={async (dashboard) => {
        await remix.client.commands["remix.dashboard.save"]({ dashboard });
      }}
    />
  );
};
export default createRemixView(Overview);
