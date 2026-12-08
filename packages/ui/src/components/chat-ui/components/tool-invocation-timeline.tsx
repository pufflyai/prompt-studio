import { Collapsible, chakra, Span } from "@chakra-ui/react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useContext, useId, useRef, useState } from "react";
import { Tooltip } from "@/components/primitives/tooltip";
import type { ChatLinkProps } from "../links/chat-link";
import { buildTimelineDocFromInvocations } from "../tool-rendering";
import { getInputObject, getStringValue, getToolLabel } from "../tool-rendering/shared";
import { getToolDescription } from "../tool-rendering/tool-description";
import { normalizeToolName } from "../utils/tool-name";
import { ChatToolExpansionContext } from "./chat-tool-expansion";
import type { ToolPart } from "./message-types";
import { type Block, type Item, type TimelineActivity, TimelineFromJSON } from "./timeline";
import { TitleInline } from "./timeline-title";
import { getToolGroupLabel, isRunningTool } from "./tool-invocation-parts";
import { getWorkingStatusProps, type WorkingActivity, WorkingElapsed, WorkingGlyph } from "./working-indicator";

export interface ToolInvocationTimelineProps extends ChatLinkProps {
  invocations: ToolPart[];
  expansionKey?: string;
  labeledBlocks?: boolean;
  hideQuestionForms?: boolean;
  activity?: WorkingActivity;
}

const isQuestionTool = (invocation: ToolPart) =>
  normalizeToolName(invocation.tool ?? "").replace(/_/g, "") === "question";

const hasToolOutput = (invocation: ToolPart) => {
  const output = invocation.state?.output;
  if (typeof output === "string") return output.trim().length > 0;
  if (Array.isArray(output)) return output.length > 0;
  if (output && typeof output === "object") return Object.keys(output).length > 0;
  return output !== undefined && output !== null;
};

const getLiveToolActivity = (invocations: ToolPart[], activity: WorkingActivity): TimelineActivity => {
  const runningTool = invocations.findLast(isRunningTool);
  if (!runningTool) return { ...activity, label: "Thinking…" };
  const command = getStringValue(getInputObject(runningTool)?.command);
  return {
    ...activity,
    label: command ?? getToolDescription(runningTool) ?? getToolLabel(runningTool.tool),
    monospace: Boolean(command),
  };
};

export function ToolInvocationTimeline(props: ToolInvocationTimelineProps) {
  const { invocations, labeledBlocks, hideQuestionForms = false, linkHandler, expansionKey, activity } = props;
  const visibleInvocations = hideQuestionForms
    ? invocations.filter((invocation) => !isQuestionTool(invocation) || hasToolOutput(invocation))
    : invocations;

  if (visibleInvocations.length === 0) return null;

  const liveActivity = activity ? getLiveToolActivity(visibleInvocations, activity) : undefined;
  const timeline = {
    invocations: visibleInvocations,
    labeledBlocks,
    linkHandler,
    expansionKey,
    activity: liveActivity,
  };
  if (visibleInvocations.length === 1) return <ToolTimeline {...timeline} />;
  return <ToolInvocationGroup key={expansionKey} {...timeline} />;
}

type ToolTimelineProps = Pick<
  ToolInvocationTimelineProps,
  "invocations" | "labeledBlocks" | "linkHandler" | "expansionKey"
> & {
  activity?: TimelineActivity;
  commandInGroupTitle?: ToolPart;
};

const getLiveToolDetails = (item: Item, activity: TimelineActivity): Block[] => {
  const visibleCommand = activity.monospace ? activity.label : undefined;
  const titleDetails = item.title.flatMap((segment): Block[] => {
    if (segment.kind === "diff" || segment.kind === "link") {
      return [
        {
          type: "component",
          render: ({ onOpenFile }) => <TitleInline seg={segment} onOpenFile={onOpenFile} />,
        },
      ];
    }
    if (segment.kind === "text" && segment.monospace && segment.text !== visibleCommand) {
      return [{ type: "code", language: "shell", code: segment.text }];
    }
    return [];
  });
  const results = item.blocks?.filter(
    (block) => !(block.type === "code" && block.language === "shell" && block.code === visibleCommand),
  );
  return [...titleDetails, ...(results ?? [])];
};

const ToolTimeline = ({
  invocations,
  labeledBlocks,
  linkHandler,
  expansionKey,
  activity,
  commandInGroupTitle,
}: ToolTimelineProps) => {
  const { items } = buildTimelineDocFromInvocations(invocations, { labeledBlocks, commandInGroupTitle });
  const visibleItems = activity
    ? items.map((item) => ({ ...item, blocks: getLiveToolDetails(item, activity) }))
    : items;

  return (
    <TimelineFromJSON
      data={{ items: visibleItems }}
      linkHandler={linkHandler}
      expansionKey={expansionKey}
      activity={activity}
    />
  );
};

const ToolInvocationGroup = (props: ToolTimelineProps) => {
  const expansion = useContext(ChatToolExpansionContext);
  const key = props.expansionKey && `tool-group:${props.expansionKey}`;
  const [open, setOpen] = useState(() => {
    const saved = key ? expansion?.get(key) : undefined;
    if (saved) return saved.size > 0;
    // The first tool may have been expanded before another call created this group.
    return Boolean(props.expansionKey && expansion?.get(props.expansionKey)?.size);
  });
  const onOpenChange = ({ open }: { open: boolean }) => {
    if (key && expansion) expansion.set(key, new Set(open ? ["open"] : []));
    setOpen(open);
  };
  const Chevron = open ? ChevronDown : ChevronRight;
  const { activity, invocations, ...timeline } = props;
  const title = activity?.label ?? getToolGroupLabel(invocations);
  const triggerId = useId();
  const titleRef = useRef<HTMLSpanElement>(null);
  const commandInGroupTitle = activity?.monospace ? invocations.findLast(isRunningTool) : undefined;

  return (
    <Collapsible.Root
      open={open}
      onOpenChange={onOpenChange}
      ids={{ trigger: triggerId }}
      lazyMount
      unmountOnExit
      data-chat-activity={activity ? "" : undefined}
    >
      <Tooltip
        content={commandInGroupTitle ? title : undefined}
        ids={{ trigger: triggerId }}
        overflowRef={titleRef}
        contentProps={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere", textStyle: "mono/XS" }}
      >
        <Collapsible.Trigger asChild>
          <chakra.button
            aria-label={activity ? `Tool details. ${title}` : undefined}
            display="inline-flex"
            alignItems="center"
            gap="xs"
            maxW="full"
            pt="2xs"
            textStyle="chat/body"
            color="fg.muted"
            cursor="pointer"
            _hover={{ color: "fg" }}
            focusVisibleRing="outside"
          >
            {activity ? <WorkingGlyph /> : null}
            <Span {...getWorkingStatusProps(activity)} ref={titleRef} truncate>
              {title}
            </Span>
            {activity ? <WorkingElapsed startedAt={activity.startedAt} /> : null}
            <Chevron size={14} aria-hidden="true" style={{ flexShrink: 0 }} />
          </chakra.button>
        </Collapsible.Trigger>
      </Tooltip>
      <Collapsible.Content pt="2xs">
        <ToolTimeline {...timeline} invocations={invocations} commandInGroupTitle={commandInGroupTitle} />
      </Collapsible.Content>
    </Collapsible.Root>
  );
};
