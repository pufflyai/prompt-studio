import { Avatar, AvatarFallback, AvatarImage } from "@ui-sdk/react/avatar";
import type { MouseEvent } from "react";
import { DiffBubble } from "@/components/diff-viewer/diff-bubble";
import { ChatLinkAnchor } from "../links/chat-link-anchor";
import { useChatLinkHandler } from "../links/chat-link-context";
import type { TitleSegment } from "./timeline";

const handleTitleLinkClick = (
  event: MouseEvent<HTMLAnchorElement>,
  seg: Extract<TitleSegment, { kind: "link" }>,
  onOpenFile?: (filePath: string) => void,
  stopPropagation = false,
) => {
  if (stopPropagation) {
    event.stopPropagation();
  }

  if (!seg.href) {
    event.preventDefault();
  }
  if (seg.filePath) {
    onOpenFile?.(seg.filePath);
  }
};

function AvatarTitleSegment({ seg }: { seg: Extract<TitleSegment, { kind: "avatar" }> }) {
  return (
    <Avatar className="pstdio-chat-tool-title-avatar">
      <AvatarImage src={seg.src} alt={seg.alt ?? ""} />
      <AvatarFallback aria-hidden />
    </Avatar>
  );
}

function DiffTitleSegment({
  seg,
  onOpenFile,
}: {
  seg: Extract<TitleSegment, { kind: "diff" }>;
  onOpenFile?: (filePath: string) => void;
}) {
  return (
    <DiffBubble
      fileName={seg.fileName}
      additions={seg.additions ?? 0}
      deletions={seg.deletions ?? 0}
      onClickFileLink={() => {
        const path = seg.filePath ?? seg.fileName;
        onOpenFile?.(path);
      }}
    />
  );
}

function LinkTitleSegment({
  seg,
  onOpenFile,
}: {
  seg: Extract<TitleSegment, { kind: "link" }>;
  onOpenFile?: (filePath: string) => void;
}) {
  const bubble = seg.variant === "bubble";
  return (
    <a
      className="pstdio-chat-tool-title-link"
      href={seg.href ?? "#"}
      data-bold={seg.bold || undefined}
      data-muted={seg.muted || undefined}
      data-bubble={bubble || undefined}
      data-interactive={Boolean(seg.href || seg.filePath) || undefined}
      onClick={(event) => handleTitleLinkClick(event, seg, onOpenFile, bubble)}
    >
      {seg.text}
    </a>
  );
}

function TextTitleSegment({
  seg,
  isClickable,
}: {
  seg: Extract<TitleSegment, { kind: "text" }>;
  isClickable?: boolean;
}) {
  return (
    <span
      className="pstdio-chat-tool-title-text"
      data-bold={seg.bold || undefined}
      data-monospace={seg.monospace || undefined}
      data-truncate={seg.truncate || undefined}
      data-clickable={isClickable && !seg.muted ? true : undefined}
    >
      {seg.text}
    </span>
  );
}

export function TitleInline({
  seg,
  isClickable,
  onOpenFile,
}: {
  seg: TitleSegment;
  isClickable?: boolean;
  onOpenFile?: (filePath: string) => void;
}) {
  const handler = useChatLinkHandler();
  if (handler && (seg.kind === "link" || seg.kind === "diff") && (seg.filePath || seg.kind === "diff")) {
    const path = seg.filePath ?? (seg.kind === "diff" ? seg.fileName : seg.text);
    return (
      <ChatLinkAnchor candidate={{ source: path, origin: "tool" }}>
        {seg.kind === "diff" ? (
          <DiffBubble fileName={seg.fileName} additions={seg.additions ?? 0} deletions={seg.deletions ?? 0} />
        ) : (
          seg.text
        )}
      </ChatLinkAnchor>
    );
  }
  switch (seg.kind) {
    case "avatar":
      return <AvatarTitleSegment seg={seg} />;
    case "diff":
      return <DiffTitleSegment seg={seg} onOpenFile={onOpenFile} />;
    case "link":
      return <LinkTitleSegment seg={seg} onOpenFile={onOpenFile} />;
    case "text":
      return <TextTitleSegment seg={seg} isClickable={isClickable} />;
    default:
      return null;
  }
}
