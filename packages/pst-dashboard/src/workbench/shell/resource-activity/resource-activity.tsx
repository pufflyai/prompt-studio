import { Box, Button, HStack, IconButton, Separator, Stack, Text } from "@chakra-ui/react";
import type { ResourceActivityEntry, ResourceRef } from "@pstdio/sdk/extensions";
import { Activity, AlertMessage, EmptyState, LazyRichMessage } from "@pstdio/ui";
import { X } from "lucide-react";
import { useState } from "react";
import { useWorkbenchTranslation } from "@/workbench/use-workbench-translation";
import type { WorkbenchCore } from "../../model";
import type { ResourceActivityBinding } from "../../model/registries/resources/resource-activity";
import { useWorkbenchStore } from "../shared/use-workbench-store";
import { activityActor, activityChangeSummary, activityTime, discussionSession } from "./activity-presentation";
import { revealActivityPassage } from "./markdown-activity";
import { ResourceActivityComposer, ResourceActivityReplyButton } from "./resource-activity-composer";
import { isPendingActivity } from "./resource-activity-outbox";
import { FindingResolutionButton, ReviewFindingRows } from "./review-finding-rows";
import { typingIndicator } from "./typing-indicator";
import { useActivityHistory } from "./use-activity-history";
import { useResourceActivity } from "./use-resource-activity";

const EntryBody = (props: {
  entry: ResourceActivityEntry;
  root?: ResourceActivityEntry;
  controller: ReturnType<typeof useResourceActivity>;
  workbench: WorkbenchCore;
  ownerInstanceId?: string;
}) => {
  const { t: translate } = useWorkbenchTranslation();
  const { entry, controller, workbench, ownerInstanceId } = props;
  const [passageMissing, setPassageMissing] = useState(false);
  const passage = entry.passage;
  const sessionId = discussionSession(entry, props.root);
  const post = controller.posts.get(entry.id);
  return (
    <Stack gap="xs">
      {entry.quote &&
        (passage ? (
          <Stack gap="2xs">
            <Button
              variant="ghost"
              alignSelf="start"
              whiteSpace="normal"
              h="auto"
              textAlign="start"
              onClick={() => setPassageMissing(!revealActivityPassage(workbench, ownerInstanceId, passage))}
            >
              “{entry.quote}”
            </Button>
            {passageMissing ? (
              <Text role="status" color="fg.muted">
                {translate("passageUnavailable")}
              </Text>
            ) : null}
          </Stack>
        ) : (
          <Text color="fg.muted">“{entry.quote}”</Text>
        ))}
      {entry.kind !== "comment" && (
        <Text textStyle="label/S/medium">
          {
            {
              review: entry.verdict === "passed" ? "Review · Approved" : "Review · Changes requested",
              implementation: "Implementation",
              change: "Change",
              comment: "Comment",
            }[entry.kind]
          }
        </Text>
      )}
      {entry.body && (
        <LazyRichMessage linkHandler={controller.references?.linkHandler} defaultState={entry.body} fullWidth />
      )}
      {entry.revision && (
        <Text color="fg.muted">
          {translate("revision")} {entry.revision.revision} · {entry.revision.headSha.slice(0, 8)}
        </Text>
      )}
      {entry.validation?.map((validation, index) => (
        <Text key={index}>
          {validation.command} — {validation.result}
        </Text>
      ))}
      {[entry.unfinished, entry.shortcuts, entry.blockers].filter(Boolean).map((detail, index) => (
        <Text key={index}>{detail}</Text>
      ))}
      {entry.attachments.map((file) => (
        <Button
          key={file.id}
          variant="ghost"
          alignSelf="start"
          maxW="full"
          minW="0"
          title={file.name}
          onClick={() =>
            void controller.action(async () => {
              const result = await controller.api.readAttachment(controller.resource, file.id);
              const url = URL.createObjectURL(new Blob([new Uint8Array(result.data)], { type: file.mimeType }));
              const anchor = document.createElement("a");
              anchor.href = url;
              anchor.download = file.name;
              anchor.click();
              setTimeout(() => URL.revokeObjectURL(url), 0);
            })
          }
        >
          <Text truncate>{file.name}</Text>
        </Button>
      ))}
      {sessionId && (
        <Button
          variant="ghost"
          alignSelf="start"
          onClick={() =>
            void workbench.navigation.openTarget({
              kind: "page",
              page: { kind: "page", extensionId: "pstdio", id: "session" },
              resource: {
                type: "session",
                id: sessionId,
                projectId: entry.resource.projectId,
                extensionId: "pstdio",
              },
            })
          }
        >
          {translate("openSession")}
        </Button>
      )}
      {post?.error && (
        <AlertMessage
          role="alert"
          status="error"
          title={translate("messageNotSent")}
          dismissible={false}
          endElement={
            <>
              <Button onClick={() => controller.discardPost(post)}>{translate("discard")}</Button>
              <Button onClick={() => controller.retryPost(post)}>{translate("retry")}</Button>
            </>
          }
        >
          {post.error}
        </AlertMessage>
      )}
      {entry.handoffError && (
        <AlertMessage
          status="error"
          title={translate(entry.sessionId ? "linkResource" : "sessionStartFailed")}
          endElement={
            <Button
              disabled={controller.busy}
              onClick={() =>
                void controller.action(async () => {
                  await controller.api.handoff(controller.resource, entry.id);
                  await controller.refresh();
                })
              }
            >
              {translate(entry.sessionId ? "retry" : "retryHandoff")}
            </Button>
          }
        >
          {entry.handoffError}
        </AlertMessage>
      )}
    </Stack>
  );
};
const ActivityEntries = (props: {
  binding: ResourceActivityBinding;
  controller: ReturnType<typeof useResourceActivity>;
  workbench: WorkbenchCore;
  ownerInstanceId?: string;
}) => {
  const { t: translate } = useWorkbenchTranslation();
  const { binding, controller, workbench, ownerInstanceId } = props;
  const replies = new Map<string, ResourceActivityEntry[]>();
  const findingThreads = new Map<string, ResourceActivityEntry[]>();
  for (const entry of controller.items) {
    if (entry.reviewFinding) {
      const id = entry.reviewFinding.reviewId;
      const threads = findingThreads.get(id) ?? [];
      threads.push(entry);
      findingThreads.set(id, threads);
    }
    if (!entry.replyToId) continue;
    const group = replies.get(entry.replyToId) ?? [];
    group.push(entry);
    replies.set(entry.replyToId, group);
  }
  const roots = new Set(controller.items.map((entry) => entry.id));
  return (
    <Activity.Feed>
      {controller.items
        .filter((entry) => !entry.replyToId || !roots.has(entry.replyToId))
        .map((entry) =>
          entry.kind === "change" ? (
            <Activity.Timeline key={entry.id} data-activity-entry={entry.id}>
              <Activity.Event actor={activityActor(entry)} timestamp={activityTime(entry.createdAt)}>
                {activityChangeSummary(entry)}
              </Activity.Event>
            </Activity.Timeline>
          ) : (
            <Activity.Comment
              key={entry.id}
              data-activity-entry={entry.id}
              actor={activityActor(entry)}
              timestamp={activityTime(entry.createdAt)}
              tone={entry.author.type === "user" ? "sent" : "default"}
              composer={typingIndicator(controller.typing.get(entry.id))}
              replies={replies.get(entry.id)?.map((reply) => (
                <Activity.Reply
                  key={reply.id}
                  data-activity-entry={reply.id}
                  actor={activityActor(reply)}
                  timestamp={activityTime(reply.createdAt)}
                >
                  <EntryBody root={entry} entry={reply} controller={controller} workbench={workbench} />
                </Activity.Reply>
              ))}
              actions={
                entry.kind === "comment" &&
                !entry.replyToId &&
                !isPendingActivity(entry) &&
                (controller.capabilities.comments || (entry.reviewFinding && controller.capabilities.resolve)) ? (
                  <HStack gap="xs">
                    {entry.reviewFinding && controller.capabilities.resolve && (
                      <FindingResolutionButton entry={entry} controller={controller} />
                    )}
                    {controller.capabilities.comments && (
                      <ResourceActivityReplyButton
                        workbench={workbench}
                        binding={binding}
                        resource={controller.resource}
                        replyToId={entry.id}
                        onPublished={() => controller.refresh()}
                      />
                    )}
                  </HStack>
                ) : undefined
              }
            >
              <EntryBody
                entry={entry}
                controller={controller}
                workbench={workbench}
                ownerInstanceId={ownerInstanceId}
              />
              {entry.kind === "review" && (
                <ReviewFindingRows
                  review={entry}
                  threads={findingThreads.get(entry.id) ?? []}
                  workbench={workbench}
                  binding={binding}
                  controller={controller}
                />
              )}
            </Activity.Comment>
          ),
        )}
      {!controller.items.length && !controller.error && <EmptyState size="sm" title={translate("noActivity")} />}
    </Activity.Feed>
  );
};
export const WorkbenchResourceActivity = (props: {
  workbench: WorkbenchCore;
  binding: ResourceActivityBinding;
  resource: ResourceRef;
  visible: boolean;
  menu?: boolean;
  ownerInstanceId?: string;
}) => {
  const { t: translate } = useWorkbenchTranslation();
  const { workbench, binding, visible } = props;
  const projectId = useWorkbenchStore(workbench.pages.store, (state) => state.projectId);
  // A link can leave out the project. Activity is read by project, so it falls back to the open one.
  const resource = props.resource.projectId ? props.resource : { ...props.resource, projectId };
  const controller = useResourceActivity(workbench, binding, resource, visible);
  const history = useActivityHistory(controller.items, Boolean(controller.cursor), visible, () =>
    controller.refresh(true),
  );
  const error = controller.error ?? (history.failed ? translate("activityHistoryFailed") : undefined);
  return (
    <Box layerStyle={props.menu ? undefined : "markdownEditorInset"} p={props.menu ? "sm" : undefined} flexShrink="0">
      <Activity.Root
        aria-label={translate("resourceActivity")}
        layerStyle={props.menu ? undefined : "documentContent"}
        overflowAnchor="none"
      >
        {!props.menu ? (
          <>
            <Separator />
            {controller.items.length > 0 && <Activity.Header />}
          </>
        ) : null}
        {error && (
          <HStack role="status" layerStyle="resourceActivityNotice">
            <Text flex="1" minW="0" lineClamp={2} title={error}>
              {error}
            </Text>
            {!controller.actionError && (
              <Button
                variant="ghost"
                size="xs"
                onClick={() => void (history.failed ? history.retry() : controller.refresh())}
              >
                {translate("retry")}
              </Button>
            )}
            <IconButton
              variant="ghost"
              size="xs"
              aria-label={translate("dismissActivityError")}
              onClick={() => {
                history.clearError();
                controller.clearError();
              }}
            >
              <X />
            </IconButton>
          </HStack>
        )}
        {controller.cursor && (
          <Box ref={history.boundary} role="status" aria-label={translate("loadingEarlierActivity")} minH="px" />
        )}
        <ActivityEntries
          binding={binding}
          controller={controller}
          workbench={workbench}
          ownerInstanceId={props.ownerInstanceId}
        />
        {typingIndicator(controller.typing.get(null))}
        {controller.capabilities.comments && <ResourceActivityComposer controller={controller.composer} />}
      </Activity.Root>
    </Box>
  );
};
