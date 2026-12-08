import type { GuestHost } from "@pstdio/sdk/extensions";
import {
  type AttributeDescriptor,
  KanbanRendererCreateDialog,
  type KanbanRendererCreateSubmission,
} from "@pstdio/ui/kanban-renderer";
import { useRef, useState } from "react";
import { buildTicketAttributes, ticketTagAttributeId } from "../../data/mappers";
import { isSingleSelectTicketTag } from "../../data/ticket-tags";
import { createTicketFormConfig, localizeTicketFormOption, localizeTicketFormValue } from "../../ticket-create-form";
import type { Plan } from "../contracts";
import { timelineTicketProperties } from "../model/ticket-properties";
import { isDefiniteGateLaunchRefusal } from "./gate-launch-recovery";
import type { PlanClient } from "./use-plan";

export interface CreateContext {
  trackId?: string;
  deadlineId?: string | null;
}
interface TicketFormProps {
  client: PlanClient;
  host: GuestHost;
  plan: Plan;
  projectId: string;
  context: CreateContext;
  kind: "ticket" | "gate";
  onDone: (id?: string) => void;
  t: (key: string, fallback?: string) => string;
}

export function TicketForm(props: TicketFormProps) {
  const { client, host, plan, projectId, context, kind, onDone, t } = props;
  const [created, setCreated] = useState<{
    id: string;
    pending: "placement" | "launch" | "check-launch";
    attemptId?: string;
  }>();
  const keepOpenAfterSubmit = useRef(false);
  const shared = createTicketFormConfig(t);
  const milestoneOptions = [
    { value: "none", label: "Unscheduled", icon: "calendar-off" },
    ...plan.sections.flatMap(({ deadline }) =>
      deadline ? [{ value: deadline.id, label: deadline.name ?? deadline.date, icon: "calendar" }] : [],
    ),
  ];
  const attributes: AttributeDescriptor[] = [
    ...buildTicketAttributes(plan.statuses, plan.tags),
    ...timelineTicketProperties(plan).attributes,
  ].flatMap((attribute) => {
    const type = attribute.type;
    if (!attribute.editable || attribute.id === "milestone" || (type.kind !== "enum" && type.kind !== "enum-multi"))
      return [];
    return [
      {
        ...attribute,
        label: localizeTicketFormValue(attribute.label, t),
        type: {
          ...type,
          options: Array.isArray(type.options)
            ? type.options.map((option) =>
                localizeTicketFormOption(option, t, (target) => void host.call("navigation.open", { target })),
              )
            : [],
        },
      },
    ];
  });
  const config = {
    ...shared,
    title: kind === "gate" ? "New agent gate" : shared.title,
    submitLabel: kind === "gate" ? "Create and review gate" : shared.submitLabel,
    fields: [
      ...shared.fields,
      {
        id: "deadline",
        label: "Milestone",
        type: "select" as const,
        defaultValue: context.deadlineId ?? "none",
        options: milestoneOptions,
      },
    ],
  };
  if (created) {
    const recovery = {
      placement: { title: "Ticket created. Retry placement.", submitLabel: "Retry placement" },
      launch: { title: "Gate created. Retry review launch.", submitLabel: "Launch review" },
      "check-launch": { title: "Gate created. Check its review launch.", submitLabel: "Check review launch" },
    }[created.pending];
    Object.assign(config, recovery);
  }
  const retryCreated = async ({ id, pending, attemptId }: NonNullable<typeof created>, deadline: string) => {
    if (pending === "check-launch") {
      const result = await client.commands["timeline.gate.check-launch"]({ ticket: id, attemptId });
      if (result.status === "ready") {
        keepOpenAfterSubmit.current = true;
        setCreated({ id, pending: "launch" });
        return;
      }
      if (result.status === "unconfirmed") throw new Error("No review session has been confirmed yet.");
      onDone(id);
      return;
    }
    if (pending === "placement") await client.commands["timeline.plan.move"]({ ticket: id, deadline });
    if (kind === "gate") {
      const launchId = crypto.randomUUID();
      try {
        await client.commands["timeline.gate.launch"]({ ticket: id, attemptId: launchId });
      } catch (error) {
        setCreated(
          isDefiniteGateLaunchRefusal(error)
            ? { id, pending: "launch" }
            : { id, pending: "check-launch", attemptId: launchId },
        );
        throw error;
      }
    }
    onDone(id);
  };
  const submit = async (submission: KanbanRendererCreateSubmission) => {
    const deadline = String(submission.values.deadline ?? (submission.attributeValues.milestone || "none"));
    if (created) return retryCreated(created, deadline);
    const attachments = await Promise.all(
      submission.files.map(async (file) =>
        host
          .call("files.upload", {
            name: file.name,
            data: await file.arrayBuffer(),
            mimeType: file.type,
            scope: { type: "project" },
          })
          .then((ref) => ({ ...ref, hash: ref.hash ?? "" })),
      ),
    );
    const input = {
      content: String(submission.values.content ?? ""),
      attributes: {
        ...submission.attributeValues,
        status: submission.attributeValues.status || defaultStatusId,
      },
      attachments,
      deadline,
    };
    const result =
      kind === "gate"
        ? await client.commands["timeline.gate.create"](input)
        : { ...(await client.commands["timeline.ticket.create"](input)), launchError: null };
    if (result.placementError) {
      setCreated({ id: result.ticket.id, pending: "placement" });
      throw new Error(`Ticket created. Could not save its milestone: ${result.placementError}`);
    }
    if (result.launchError) {
      setCreated(
        result.launchStatus === "unconfirmed"
          ? { id: result.ticket.id, pending: "check-launch", attemptId: result.launchAttemptId }
          : { id: result.ticket.id, pending: "launch" },
      );
      throw new Error(`Gate created. Could not launch its review: ${result.launchError}`);
    }
    onDone(result.ticket.id);
  };
  const grouping = plan.trackProperty;
  const groupValue = context.trackId && grouping && isSingleSelectTicketTag(grouping) ? context.trackId : undefined;
  const columnAttributeId = groupValue && grouping ? ticketTagAttributeId(grouping) : "status";
  const defaultStatusId = plan.statuses.find((status) => status.isDefault)?.id ?? "";
  return (
    <KanbanRendererCreateDialog
      open
      draftKey={JSON.stringify(["timeline-create", projectId, kind, context.trackId, context.deadlineId])}
      columnId={groupValue ?? defaultStatusId}
      columnAttributeId={columnAttributeId}
      attributes={created ? [] : attributes}
      config={
        created
          ? {
              ...config,
              fields:
                created.pending === "placement"
                  ? [
                      {
                        id: "deadline",
                        label: "Milestone",
                        type: "select",
                        defaultValue: context.deadlineId ?? "none",
                        options: milestoneOptions,
                      },
                    ]
                  : [],
            }
          : config
      }
      onClose={() => {
        if (keepOpenAfterSubmit.current) {
          keepOpenAfterSubmit.current = false;
          return;
        }
        onDone();
      }}
      onSubmit={submit}
    />
  );
}
