import { ScrollArea } from "@pstdio/ui";
import { ZiplineDashboard } from "../apps/zipline-dashboard";
import { createRemixView, type RemixView, useRelease, Waiting } from "../remix/remix-root";
import { issueResource, openIssuePanel } from "../zipline-refs";

const Insights = ({ remix }: { remix: RemixView }) => {
  const { data, error, refresh } = useRelease(remix);
  if (!data) return <Waiting error={error} onRetry={refresh} />;
  return (
    <ScrollArea h="full">
      <ZiplineDashboard
        issues={data.issues}
        onOpen={(issue) => remix.navigate(openIssuePanel("insights", issueResource(issue, remix.scope)))}
      />
    </ScrollArea>
  );
};
export default createRemixView(Insights);
