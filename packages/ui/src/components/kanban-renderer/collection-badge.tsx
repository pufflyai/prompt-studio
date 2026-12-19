import { Badge, Icon, Text } from "@chakra-ui/react";
import { ArrowUpRight } from "lucide-react";
import { resolveIconComponent } from "../../utils/resolve-icon-component";
import { preventRowAccessoryDrag } from "../list-row/list-row-accessory-events";
import { Tooltip } from "../primitives/tooltip";

export interface CollectionBadgeProps {
  label: string;
  icon?: string;
  iconColor?: string;
  iconLabel?: string;
  external?: boolean;
  color?: string;
  tooltip?: string;
  onClick?: () => void;
}

export const CollectionBadge = (props: CollectionBadgeProps) => {
  const { label, icon, iconColor, iconLabel, external, color, tooltip, onClick } = props;
  const BadgeIcon = icon ? resolveIconComponent(icon) : undefined;
  const name = tooltip ?? label;
  const accessibleName = [
    name,
    iconLabel && !name.includes(iconLabel) ? iconLabel : undefined,
    external ? "Opens in browser" : undefined,
  ]
    .filter(Boolean)
    .join(" · ");

  const content = (
    <>
      {BadgeIcon ? <Icon as={BadgeIcon} color={iconColor} boxSize="3.5" flexShrink={0} aria-hidden="true" /> : null}
      <Text as="span" textStyle="label/XS/medium" minW="0" maxW="10rem" truncate>
        {label}
      </Text>
      {external && onClick ? <Icon as={ArrowUpRight} boxSize="3.5" flexShrink={0} aria-hidden="true" /> : null}
    </>
  );

  const sharedProps = {
    display: "inline-flex",
    gap: "2xs",
    alignItems: "center",
    minW: "0",
    maxW: "100%",
    variant: color ? "subtle" : "ticket",
    colorPalette: color ?? "gray",
    size: "sm",
    textStyle: "label/XS/medium",
    "data-testid": "collection-badge",
    onMouseDown: preventRowAccessoryDrag,
    onPointerDown: (event: { stopPropagation(): void }) => event.stopPropagation(),
    onKeyDown: (event: { stopPropagation(): void }) => event.stopPropagation(),
  } as const;

  const badge = onClick ? (
    <Badge asChild {...sharedProps} cursor="pointer">
      <button
        type="button"
        aria-label={accessibleName}
        onClick={(event) => {
          event.stopPropagation();
          onClick();
        }}
      >
        {content}
      </button>
    </Badge>
  ) : (
    <Badge as="span" {...sharedProps} cursor="default" onClick={(event) => event.stopPropagation()}>
      {content}
    </Badge>
  );
  return tooltip ? <Tooltip content={tooltip}>{badge}</Tooltip> : badge;
};
