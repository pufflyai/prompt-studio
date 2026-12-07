import { ScrollArea, Tooltip } from "@pstdio/ui";
import { useCollectionViewStore } from "@pstdio/ui/collection-view";
import { type AttributeDescriptor, buildDisplayPropertyOptions } from "@pstdio/ui/kanban-renderer";
import { Button } from "@ui-sdk/react/button";
import { Popover, PopoverContent, PopoverTrigger } from "@ui-sdk/react/popover";
import { Check, Settings2 } from "lucide-react";
import { useTimelinePresentation } from "./timeline-presentation";
import { timelineInitialState } from "./timeline-query";
import "./planner-timeline.css";

interface TimelineDisplayMenuProps {
  storageKey: string;
  attributes: AttributeDescriptor[];
  groupTags?: { id: string; name: string }[];
}

export function TimelineDisplayMenu(props: TimelineDisplayMenuProps) {
  const { storageKey, attributes, groupTags = [] } = props;
  const { settings, setSettings } = useCollectionViewStore(storageKey, timelineInitialState, (state) => state);
  const presentation = useTimelinePresentation();
  const groupTagId = groupTags.find(({ id }) => id === presentation.value.groupTagId)?.id ?? null;
  const properties = settings.displayProperties;
  return (
    <Popover>
      <Tooltip content="Display">
        <PopoverTrigger aria-label="Display settings" render={<Button data-variant="ghost" data-size="2xs" />}>
          <Settings2 />
        </PopoverTrigger>
      </Tooltip>
      <PopoverContent
        side="bottom"
        align="end"
        sideOffset={8}
        aria-label="Display settings"
        className="planner-timeline-display"
      >
        <h3 className="planner-timeline-display-heading">Group by tag</h3>
        <ScrollArea style={{ maxHeight: "var(--pstdio-filter-height, 17rem)" }}>
          <fieldset className="planner-timeline-display-options" aria-label="Group by tag">
            {[{ id: null, name: "None" }, ...groupTags].map(({ id, name }) => (
              <Button
                key={id ?? ""}
                data-size="2xs"
                data-variant="ghost"
                aria-pressed={groupTagId === id}
                onClick={() => {
                  if (groupTagId !== id) presentation.update({ groupTagId: id, collapsedTracks: [] });
                }}
              >
                {groupTagId === id ? <Check aria-hidden="true" /> : null}
                {name}
              </Button>
            ))}
          </fieldset>
        </ScrollArea>
        <h3 className="planner-timeline-display-heading">Properties</h3>
        <ScrollArea style={{ maxHeight: "var(--pstdio-filter-height, 17rem)" }}>
          <div className="planner-timeline-display-options">
            {buildDisplayPropertyOptions(attributes).map(({ value, label }) => (
              <Button
                key={value}
                data-size="2xs"
                data-variant="ghost"
                aria-pressed={properties.includes(value)}
                onClick={() =>
                  setSettings({
                    displayProperties: properties.includes(value)
                      ? properties.filter((property) => property !== value)
                      : [...properties, value],
                  })
                }
              >
                {label}
              </Button>
            ))}
          </div>
        </ScrollArea>
        <h3 className="planner-timeline-display-heading">Milestones</h3>
        <div className="planner-timeline-display-options">
          {(
            [
              ["showPassedMilestones", "Show passed milestones"],
              ["showCompletedMilestones", "Show completed milestones"],
            ] as const
          ).map(([key, label]) => (
            <Button
              key={key}
              data-size="2xs"
              data-variant="ghost"
              aria-pressed={presentation.value[key] !== false}
              onClick={() => presentation.update({ [key]: presentation.value[key] === false })}
            >
              {presentation.value[key] !== false ? <Check aria-hidden="true" /> : null}
              {label}
            </Button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
