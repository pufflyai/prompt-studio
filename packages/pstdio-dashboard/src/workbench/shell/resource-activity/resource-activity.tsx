import type { ResourceActivityEntry, ResourceRef } from "@pstdio/sdk/extensions";
import { Activity, AlertMessage, EmptyState, LazyRichMessage } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Separator as SdkSeparator } from "@ui-sdk/react/separator";
import { X } from "lucide-react";
import { useState } from "react";
import type { WorkbenchCore } from "../../model";
import type { ResourceActivityBinding } from "../../model/registries/resources/resource-activity";
import { activityActor, activityChangeSummary, activityTime } from "./activity-presentation";
import { revealActivityPassage } from "./markdown-activity";
import { ResourceActivityComposer, ResourceActivityReplyButton } from "./resource-activity-composer";
import { useActivityHistory } from "./use-activity-history";
import { useResourceActivity } from "./use-resource-activity";

const EntryBody = (props: {
  entry: ResourceActivityEntry;
  controller: ReturnType<typeof useResourceActivity>;
  workbench: WorkbenchCore;
  ownerInstanceId?: string;
}) => {
  const { entry, controller, workbench, ownerInstanceId } = props;
  const [passageMissing, setPassageMissing] = useState(false);
  const passage = entry.passage;
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)" }}>
      {entry.quote &&
        (passage ? (
          <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xs)" }}>
            <SdkButton
              data-variant="ghost"
              onClick={() => setPassageMissing(!revealActivityPassage(workbench, ownerInstanceId, passage))}
              style={{ alignSelf: "start", whiteSpace: "normal", height: "auto", textAlign: "start" }}
            >
              “{entry.quote}”
            </SdkButton>
            {passageMissing ? (
              <p role="status" style={{ color: "var(--ui-muted-foreground)" }}>
                Passage unavailable
              </p>
            ) : null}
          </div>
        ) : (
          <p style={{ color: "var(--ui-muted-foreground)" }}>“{entry.quote}”</p>
        ))}
      {entry.kind !== "comment" && (
        <p className="dashboard-label-small" style={{ fontWeight: 500 }}>
          {
            {
              review: entry.verdict === "passed" ? "Review · Approved" : "Review · Changes requested",
              implementation: "Implementation",
              change: "Change",
              comment: "Comment",
            }[entry.kind]
          }
        </p>
      )}
      {entry.body && <LazyRichMessage defaultState={entry.body} fullWidth />}
      {entry.revision && (
        <p style={{ color: "var(--ui-muted-foreground)" }}>
          Revision {entry.revision.revision} · {entry.revision.headSha.slice(0, 8)}
        </p>
      )}
      {entry.validation?.map((validation, index) => (
        <p key={index}>
          {validation.command} — {validation.result}
        </p>
      ))}
      {entry.findings?.map((finding, index) => (
        <p key={index}>
          {finding.severity}
          {finding.path ? ` · ${finding.path}:${finding.startLine}` : ""}: {finding.body}
        </p>
      ))}
      {[entry.unfinished, entry.shortcuts, entry.blockers].filter(Boolean).map((detail, index) => (
        <p key={index}>{detail}</p>
      ))}
      {entry.attachments.map((file) => (
        <SdkButton
          key={file.id}
          data-variant="ghost"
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
          style={{ alignSelf: "start", maxWidth: "100%", minWidth: 0 }}
        >
          <p style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{file.name}</p>
        </SdkButton>
      ))}
      {entry.sessionId && (
        <SdkButton
          data-variant="ghost"
          onClick={() =>
            void workbench.navigation.openTarget({
              kind: "page",
              page: { kind: "page", extensionId: "pstdio", id: "session" },
              resource: {
                type: "session",
                id: entry.sessionId!,
                projectId: entry.resource.projectId,
                extensionId: "pstdio",
              },
            })
          }
          style={{ alignSelf: "start" }}
        >
          Open session
        </SdkButton>
      )}
      {entry.handoffError && (
        <AlertMessage
          status="error"
          title="Session could not start"
          endElement={
            <SdkButton
              disabled={controller.busy}
              onClick={() =>
                void controller.action(async () => {
                  await controller.api.handoff(controller.resource, entry.id);
                  await controller.refresh();
                })
              }
            >
              Retry handoff
            </SdkButton>
          }
        >
          {entry.handoffError}
        </AlertMessage>
      )}
    </div>
  );
};
const ActivityEntries = (props: {
  binding: ResourceActivityBinding;
  controller: ReturnType<typeof useResourceActivity>;
  workbench: WorkbenchCore;
  ownerInstanceId?: string;
}) => {
  const { binding, controller, workbench, ownerInstanceId } = props;
  const replies = new Map<string, ResourceActivityEntry[]>();
  for (const entry of controller.items) {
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
              replies={replies.get(entry.id)?.map((reply) => (
                <Activity.Reply
                  key={reply.id}
                  data-activity-entry={reply.id}
                  actor={activityActor(reply)}
                  timestamp={activityTime(reply.createdAt)}
                >
                  <EntryBody entry={reply} controller={controller} workbench={workbench} />
                </Activity.Reply>
              ))}
              actions={
                entry.kind === "comment" && !entry.replyToId && controller.capabilities.comments ? (
                  <ResourceActivityReplyButton
                    workbench={workbench}
                    binding={binding}
                    resource={controller.resource}
                    replyToId={entry.id}
                    onPublished={() => controller.refresh()}
                  />
                ) : undefined
              }
            >
              <EntryBody
                entry={entry}
                controller={controller}
                workbench={workbench}
                ownerInstanceId={ownerInstanceId}
              />
            </Activity.Comment>
          ),
        )}
      {!controller.items.length && !controller.error && (
        <EmptyState title="No activity yet" style={{ paddingBlock: "var(--pstdio-space-md)" }} />
      )}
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
  const { workbench, binding, resource, visible } = props;
  const controller = useResourceActivity(workbench, binding, resource, visible);
  const history = useActivityHistory(controller.items, Boolean(controller.cursor), visible, () =>
    controller.refresh(true),
  );
  const error = controller.error ?? (history.failed ? "Cannot retrieve earlier activity." : undefined);
  return (
    <div style={{ padding: props.menu ? "var(--pstdio-space-lg)" : "var(--pstdio-space-2xl)", flexShrink: 0 }}>
      <Activity.Root
        aria-label="Resource activity"
        style={{
          maxWidth: props.menu ? undefined : "45rem",
          marginInline: props.menu ? undefined : "auto",
          overflowAnchor: "none",
        }}
      >
        {!props.menu ? (
          <>
            <SdkSeparator />
            <Activity.Header />
          </>
        ) : null}
        {error && (
          <div
            role="status"
            className="dashboard-activity-notice"
            style={{ display: "flex", alignItems: "center", gap: "var(--ui-spacing)" }}
          >
            <p
              style={{
                flex: 1,
                minWidth: 0,
                display: "-webkit-box",
                WebkitBoxOrient: "vertical",
                WebkitLineClamp: 2,
                overflow: "hidden",
              }}
              title={error}
            >
              {error}
            </p>
            {!controller.actionError && (
              <SdkButton
                data-variant="ghost"
                data-size="xs"
                onClick={() => void (history.failed ? history.retry() : controller.refresh())}
              >
                Retry
              </SdkButton>
            )}
            <SdkButton
              data-variant="ghost"
              data-size="xs"
              aria-label="Dismiss Activity error"
              onClick={() => {
                history.clearError();
                controller.clearError();
              }}
            >
              <X />
            </SdkButton>
          </div>
        )}
        {controller.cursor && (
          <div ref={history.boundary} role="status" aria-label="Loading earlier activity" style={{ minHeight: 1 }} />
        )}
        <ActivityEntries
          binding={binding}
          controller={controller}
          workbench={workbench}
          ownerInstanceId={props.ownerInstanceId}
        />
        {controller.capabilities.comments && <ResourceActivityComposer controller={controller.composer} />}
      </Activity.Root>
    </div>
  );
};
