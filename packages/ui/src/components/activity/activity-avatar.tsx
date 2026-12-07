import { Avatar, AvatarFallback, AvatarImage } from "@ui-sdk/react/avatar";
import type { ReactNode } from "react";
import type { ActivityActor } from "./activity.types";
import "./activity-avatar.css";

export interface ActivityAvatarProps {
  actor?: ActivityActor;
  icon?: ReactNode;
  color?: string;
  background?: string;
}

const avatarColors: Readonly<Record<string, string>> = {
  fg: "var(--ui-foreground)",
  "fg.muted": "var(--ui-muted-foreground)",
  "fg.info": "var(--pstdio-fg-info)",
  "fg.warning": "var(--pstdio-fg-warning)",
  "fg.error": "var(--pstdio-fg-error)",
  "fg.success": "var(--pstdio-fg-success)",
  "bg.muted": "var(--ui-muted)",
  "bg.info": "var(--pstdio-bg-info)",
  "bg.warning": "var(--pstdio-bg-warning)",
  "bg.error": "var(--pstdio-bg-error)",
  "bg.success": "var(--pstdio-bg-success)",
};

export const ActivityAvatar = (props: ActivityAvatarProps) => {
  const { actor, icon, color = "fg.muted", background = "bg.muted" } = props;
  const style = { color: avatarColors[color] ?? color, background: avatarColors[background] ?? background };
  if (icon) {
    return (
      <span className="pstdio-activity-avatar" style={style}>
        {icon}
      </span>
    );
  }
  if (actor?.showAvatar === false) return null;

  const name = actor?.name.trim();
  const words = name?.split(/\s+/) ?? [];
  const first = Array.from(words[0] ?? "")[0] ?? "";
  const last = words.length > 1 ? (Array.from(words.at(-1) ?? "")[0] ?? "") : "";
  return (
    <Avatar className="pstdio-activity-avatar" style={style}>
      {actor?.avatarSrc ? <AvatarImage src={actor.avatarSrc} alt={actor.avatarAlt ?? actor.name} /> : null}
      <AvatarFallback aria-hidden>{(first + last).toUpperCase()}</AvatarFallback>
    </Avatar>
  );
};
