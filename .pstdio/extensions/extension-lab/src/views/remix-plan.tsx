import { PlanTimeline } from "../remix/plan-timeline";
import { createRemixView, type RemixView, useRelease, Waiting } from "../remix/remix-root";

const Plan = ({ remix }: { remix: RemixView }) => {
  const { data, error, refresh } = useRelease(remix);
  if (!data) return <Waiting error={error} onRetry={refresh} />;
  return (
    <PlanTimeline
      issues={data.issues}
      onOpen={remix.open}
      onMove={(id, target) => void remix.client.commands["remix.plan.move"]({ id, ...target })}
    />
  );
};
export default createRemixView(Plan);
