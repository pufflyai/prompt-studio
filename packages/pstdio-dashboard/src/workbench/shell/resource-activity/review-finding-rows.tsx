import { HStack, Stack, Text } from "@chakra-ui/react";
import type { ResourceActivityEntry } from "@pstdio/sdk/extensions";
import type { WorkbenchCore } from "../../model";
import type { ResourceActivityBinding } from "../../model/registries/resources/resource-activity";
import { ResourceActivityReplyButton } from "./resource-activity-composer";
import type { useResourceActivity } from "./use-resource-activity";

export const ReviewFindingRows = (props: {
  review: ResourceActivityEntry;
  threads: ResourceActivityEntry[];
  workbench: WorkbenchCore;
  binding: ResourceActivityBinding;
  controller: ReturnType<typeof useResourceActivity>;
}) => {
  const { review, threads, workbench, binding, controller } = props;
  if (!review.findings?.length) return null;
  return (
    <Stack gap="xs">
      {review.findings.map((finding, index) => {
        const related = threads.filter((entry) => entry.reviewFinding?.index === index);
        const thread = related.find((entry) => !entry.resolved) ?? related.at(-1);
        const location = finding.path && [finding.path, finding.startLine].filter(Boolean).join(":");
        return (
          <HStack key={index} gap="xs" align="start">
            <Text flex="1">
              {location ? `${finding.severity} · ${location}` : finding.severity}: {finding.body}
              {thread?.resolved ? " (resolved)" : ""}
            </Text>
            {controller.capabilities.comments && (
              <ResourceActivityReplyButton
                workbench={workbench}
                binding={binding}
                resource={controller.resource}
                {...(thread
                  ? { replyToId: thread.id }
                  : {
                      reviewFinding: { reviewId: review.id, index },
                      quote: finding.body.slice(0, 10000),
                    })}
                onPublished={() => controller.refresh()}
              />
            )}
          </HStack>
        );
      })}
    </Stack>
  );
};
