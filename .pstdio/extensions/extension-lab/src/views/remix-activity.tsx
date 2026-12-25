import { Activity, AlertMessage, ScrollArea } from "@pstdio/ui";
import { ActivityItem } from "../remix/activity-feed";
import { createRemixView, type RemixView, Retry, useActivity } from "../remix/remix-root";

/** The same comments and changes that each issue shows, read from the platform and joined into one feed. */
const ReleaseActivity = ({ remix }: { remix: RemixView }) => {
  const { data = [], error, refresh } = useActivity(remix);
  return (
    <ScrollArea h="full">
      <Activity.Root p="sm">
        <Activity.Header title="Recent activity" />
        {error ? (
          <AlertMessage status="error" title="Could not read the activity" endElement={<Retry onRetry={refresh} />} />
        ) : null}
        <Activity.Feed gap="sm">
          {data.map((item) => (
            <ActivityItem key={item.entry.id} item={item} onOpen={remix.open} />
          ))}
        </Activity.Feed>
      </Activity.Root>
    </ScrollArea>
  );
};
export default createRemixView(ReleaseActivity);
