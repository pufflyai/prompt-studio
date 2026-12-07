import type { LucideIcon } from "lucide-react";
import * as lucideIcons from "lucide-react";
import type { CSSProperties } from "react";
import { preventRowAccessoryDrag } from "../list-row/list-row-accessory-events";
import { Tooltip } from "../primitives/tooltip";
import "./collection-badge.css";

export interface CollectionBadgeProps {
  label: string;
  icon?: string;
  color?: string;
  tooltip?: string;
  onClick?: () => void;
}

const toPascalCase = (value: string) =>
  value
    .split(/[^a-zA-Z0-9]+/)
    .filter(Boolean)
    .map((part) => `${part.charAt(0).toUpperCase()}${part.slice(1)}`)
    .join("");

const resolveIcon = (name: string | undefined) => {
  if (!name) return undefined;
  const pascalName = toPascalCase(name);
  for (const candidate of [name, pascalName, `${pascalName}Icon`]) {
    const component = (lucideIcons as Record<string, unknown>)[candidate];
    if (component && (typeof component === "function" || typeof component === "object")) {
      return component as LucideIcon;
    }
  }
  return undefined;
};

export const CollectionBadge = (props: CollectionBadgeProps) => {
  const { label, icon, color, tooltip, onClick } = props;
  const BadgeIcon = resolveIcon(icon);

  const content = (
    <>
      {BadgeIcon ? <BadgeIcon size={14} aria-hidden="true" /> : null}
      <span className="pstdio-collection-badge-label">{label}</span>
    </>
  );

  const sharedProps = {
    className: "pstdio-collection-badge",
    "data-colored": Boolean(color) || undefined,
    style: color
      ? ({
          "--pstdio-collection-badge-color": `var(--pstdio-tag-${color}, var(--ui-muted-foreground))`,
        } as CSSProperties)
      : undefined,
    "data-testid": "collection-badge",
    onMouseDown: preventRowAccessoryDrag,
    onPointerDown: (event: { stopPropagation(): void }) => event.stopPropagation(),
    onKeyDown: (event: { stopPropagation(): void }) => event.stopPropagation(),
  } as const;

  const badge = onClick ? (
    <button
      {...sharedProps}
      type="button"
      aria-label={tooltip}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
    >
      {content}
    </button>
  ) : (
    // biome-ignore lint/a11y/noStaticElementInteractions: The badge prevents the enclosing row from handling its click.
    // biome-ignore lint/a11y/useKeyWithClickEvents: A read-only badge has no associated action.
    <span {...sharedProps} onClick={(event) => event.stopPropagation()}>
      {content}
    </span>
  );
  return tooltip ? <Tooltip content={tooltip}>{badge}</Tooltip> : badge;
};
