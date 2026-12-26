import { Box } from "@chakra-ui/react";
import { Activity, ScrollArea } from "@pstdio/ui";
import { RichMessage } from "@pstdio/ui/rich-text";
import { issueLink, releaseNotes } from "../remix/release-notes";
import { createRemixView, type RemixView, useRelease, Waiting } from "../remix/remix-root";

const ReleaseNotes = ({ remix }: { remix: RemixView }) => {
  const { data, error, refresh } = useRelease(remix);
  if (!data) return <Waiting error={error} onRetry={refresh} />;
  return (
    <ScrollArea h="full">
      <Activity.Header title="Release notes" p="sm" />
      <Box
        px="sm"
        pb="md"
        onClickCapture={(event) => {
          const href = (event.target as HTMLElement).closest("a[href]")?.getAttribute("href");
          if (!href?.startsWith(issueLink)) return;
          event.preventDefault();
          event.stopPropagation();
          remix.open(href.slice(issueLink.length));
        }}
      >
        <RichMessage fullWidth defaultState={releaseNotes(data.issues)} />
      </Box>
    </ScrollArea>
  );
};
export default createRemixView(ReleaseNotes);
