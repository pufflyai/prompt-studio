import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import type { ResourceActivityEntry } from "@pstdio/sdk/extensions";
import { ActionErrorSlot, AlertMessage } from "@pstdio/ui";
import { useState } from "react";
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
        const resolved = related.length > 0 && related.every((entry) => entry.resolved);
        const location = finding.path && [finding.path, finding.startLine].filter(Boolean).join(":");
        return (
          <HStack key={index} gap="xs" align="start">
            <Text flex="1">
              {location ? `${finding.severity} · ${location}` : finding.severity}: {finding.body}
              {resolved ? " (resolved)" : ""}
            </Text>
            {controller.capabilities.comments && (
              <ResourceActivityReplyButton
                workbench={workbench}
                binding={binding}
                resource={controller.resource}
                reviewFinding={{ reviewId: review.id, index }}
                onPublished={() => controller.refresh()}
              />
            )}
          </HStack>
        );
      })}
    </Stack>
  );
};

export const FindingResolutionButton = (props: {
  entry: ResourceActivityEntry;
  controller: ReturnType<typeof useResourceActivity>;
}) => {
  const { entry, controller } = props;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string>();
  const resolve = async () => {
    setPending(true);
    setError(undefined);
    try {
      await controller.api.resolve(controller.resource, entry.id, !entry.resolved);
      await controller.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setPending(false);
    }
  };
  return (
    <Stack gap="xs" position="relative">
      <Button variant="ghost" size="xs" loading={pending} onClick={() => void resolve()}>
        {entry.resolved ? "Reopen finding" : "Resolve finding"}
      </Button>
      {error && (
        <ActionErrorSlot edge="above">
          <AlertMessage compact status="error" title={error} onClose={() => setError(undefined)} />
        </ActionErrorSlot>
      )}
    </Stack>
  );
};
