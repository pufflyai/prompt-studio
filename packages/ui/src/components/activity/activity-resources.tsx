import { Button, Icon, Text, Wrap } from "@chakra-ui/react";
import { useState } from "react";
import { resolveIconComponent } from "@/utils/resolve-icon-component";
import { getIconComponent } from "../primitives/icon-options";
import { Tooltip } from "../primitives/tooltip";

export interface ActivityResource {
  id: string;
  label: string;
  /** Icon name of the resource kind, for example `ticket`. */
  icon?: string;
  /** Kind shown before the label in the tooltip and to screen readers, for example "Ticket". */
  kind?: string;
}

export interface ActivityResourcesProps<Resource extends ActivityResource = ActivityResource> {
  resources: readonly Resource[];
  onSelect(resource: Resource): void;
  /** Accessible name of the group. */
  label?: string;
  /** Resources shown before the rest collapse behind one button. */
  limit?: number;
  moreLabel?(count: number): string;
  lessLabel?: string;
}

export const ActivityResources = <Resource extends ActivityResource>(props: ActivityResourcesProps<Resource>) => {
  const {
    resources,
    onSelect,
    label = "Linked resources",
    limit = 4,
    moreLabel = (count) => `Show ${count} more`,
    lessLabel = "Show fewer",
  } = props;
  const [expanded, setExpanded] = useState(false);
  if (!resources.length) return null;
  // A button that hides one resource takes the space of that resource.
  const collapsible = resources.length > limit + 1;
  const visible = collapsible && !expanded ? resources.slice(0, limit) : resources;

  return (
    <Wrap gap="2xs" role="group" aria-label={label}>
      {visible.map((resource) => {
        const name = resource.kind ? `${resource.kind}: ${resource.label}` : resource.label;
        return (
          <Tooltip key={resource.id} content={name}>
            <Button
              type="button"
              size="2xs"
              variant="outline"
              maxW="full"
              minW="0"
              aria-label={name}
              onClick={() => onSelect(resource)}
            >
              <Icon
                as={resolveIconComponent(resource.icon ?? "link") ?? getIconComponent("link")}
                boxSize="12px"
                color="fg.muted"
              />
              <Text as="span" truncate maxW="14rem">
                {resource.label}
              </Text>
            </Button>
          </Tooltip>
        );
      })}
      {collapsible && (
        <Button
          type="button"
          size="2xs"
          variant="ghost"
          color="fg.muted"
          aria-expanded={expanded}
          onClick={() => setExpanded(!expanded)}
        >
          {expanded ? lessLabel : moreLabel(resources.length - limit)}
        </Button>
      )}
    </Wrap>
  );
};
