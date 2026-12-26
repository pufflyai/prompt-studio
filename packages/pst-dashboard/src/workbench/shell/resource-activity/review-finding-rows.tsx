import { Button, HStack, Stack, Text } from "@chakra-ui/react";
import type { ResourceActivityEntry } from "@pstdio/sdk/extensions";
import { AlertMessage, ScopedPopover as Popover, Portal } from "@pstdio/ui";
import { useRef, useState } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore } from "../../model";
import type { ResourceActivityBinding } from "../../model/registries/resources/resource-activity";
import { ResourceActivityReplyButton } from "./resource-activity-composer";
import { typingIndicator } from "./typing-indicator";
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
            <Stack flex="1" gap="xs">
              <Text>
                {location ? `${finding.severity} · ${location}` : finding.severity}: {finding.body}
                {resolved ? " (resolved)" : ""}
              </Text>
              {typingIndicator(controller.typing.get(`finding:${review.id}:${index}`))}
            </Stack>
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
  const { t: translate } = useWorkbenchTranslation();
  const { entry, controller } = props;
  const [error, setError] = useState<string>();
  const button = useRef<HTMLButtonElement>(null);
  const action = useRef(0);
  const resolve = async () => {
    const attempt = ++action.current;
    setError(undefined);
    try {
      await controller.resolveFinding(entry);
    } catch (reason) {
      if (action.current === attempt) setError(reason instanceof Error ? reason.message : String(reason));
    }
  };
  return (
    <Popover.Root
      open={Boolean(error)}
      autoFocus={false}
      positioning={{ placement: "bottom-end", strategy: "fixed" }}
      onOpenChange={({ open }) => {
        if (!open) setError(undefined);
      }}
    >
      <Popover.Trigger asChild>
        <Button ref={button} variant="ghost" size="xs" onClick={() => !error && void resolve()}>
          {entry.resolved ? translate("reopenFinding") : translate("resolveFinding")}
        </Button>
      </Popover.Trigger>
      {error && (
        <Portal>
          <Popover.Positioner>
            <Popover.Content aria-label={translate("findingUpdateError")}>
              <AlertMessage
                compact
                status="error"
                title={translate("findingUpdateFailed")}
                onClose={() => {
                  setError(undefined);
                  button.current?.focus();
                }}
              >
                {error}
              </AlertMessage>
            </Popover.Content>
          </Popover.Positioner>
        </Portal>
      )}
    </Popover.Root>
  );
};
