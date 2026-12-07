import { Avatar, AvatarFallback, AvatarImage } from "@ui-sdk/react/avatar";
import { getIconComponent } from "../utils/get-icon";
import type { Indicator } from "./timeline";

export function IndicatorView(props: { ind?: Indicator }) {
  const { ind } = props;
  if (!ind || ind.type === "none") return null;

  if (ind.type === "icon") {
    const IndicatorIcon = getIconComponent(ind.icon);
    return (
      <span className="pstdio-chat-tool-indicator" aria-hidden>
        <IndicatorIcon size={14} strokeWidth={1} />
      </span>
    );
  }

  return (
    <Avatar className="pstdio-chat-tool-indicator">
      <AvatarImage src={ind.src} alt={ind.alt ?? ""} />
      <AvatarFallback aria-hidden />
    </Avatar>
  );
}
