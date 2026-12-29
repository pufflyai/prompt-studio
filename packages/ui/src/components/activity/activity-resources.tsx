import { Button, chakra, Icon, Wrap } from "@chakra-ui/react";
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

// Names such as "PS-12 Fix the list" and "PS-12 Fix the list on phones" differ only at the end,
// so a name without enough room is shortened before its last characters.
const visibleEndLength = 13;

const ShortLabel = ({ label }: { label: string }) => {
  const characters = Array.from(label);
  return (
    <chakra.span display="inline-flex" minW="0" whiteSpace="pre">
      <chakra.span overflow="hidden" textOverflow="ellipsis">
        {characters.slice(0, -visibleEndLength).join("")}
      </chakra.span>
      <chakra.span flexShrink="0">{characters.slice(-visibleEndLength).join("")}</chakra.span>
    </chakra.span>
  );
};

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
  // Links change while someone uses the list. The resource and toggle they last used stay in place.
  // Blur does not release them: that would move buttons during a click or drop focus on a window switch.
  const [lastUsed, setLastUsed] = useState<string>();
  const [toggleUsed, setToggleUsed] = useState(false);
  if (!resources.length) return null;
  // A button that hides one resource takes the space of that resource.
  const collapsible = resources.length > (toggleUsed ? limit : limit + 1);
  const visible = resources.filter(
    (resource, index) => !collapsible || expanded || index < limit || resource.id === lastUsed,
  );
  const hiddenCount = resources.length - visible.length;

  return (
    <Wrap gap="2xs" role="group" aria-label={label}>
      {visible.map((resource) => {
        const name = resource.kind ? `${resource.kind}: ${resource.label}` : resource.label;
        return (
          <Tooltip key={resource.id} content={name}>
            <Button
              type="button"
              size="xs"
              variant="outline"
              maxW="min(100%, 280px)"
              minW="0"
              aria-label={name}
              onFocus={() => setLastUsed(resource.id)}
              onClick={() => onSelect(resource)}
            >
              <Icon
                as={resolveIconComponent(resource.icon ?? "link") ?? getIconComponent("link")}
                boxSize="12px"
                color="fg.muted"
              />
              <ShortLabel label={resource.label} />
            </Button>
          </Tooltip>
        );
      })}
      {collapsible && (expanded || hiddenCount > 0) && (
        <Button
          type="button"
          size="xs"
          variant="ghost"
          color="fg.muted"
          aria-expanded={expanded}
          onFocus={() => setToggleUsed(true)}
          onClick={() => {
            setLastUsed(undefined);
            setExpanded(!expanded);
          }}
        >
          {expanded ? lessLabel : moreLabel(hiddenCount)}
        </Button>
      )}
    </Wrap>
  );
};
