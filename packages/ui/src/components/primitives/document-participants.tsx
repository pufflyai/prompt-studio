import { Avatar, AvatarFallback } from "@ui-sdk/react/avatar";
import type { CSSProperties } from "react";
import { Tooltip } from "./tooltip";
import "./document-participants.css";

export const documentParticipantColors = [
  "blue",
  "purple",
  "teal",
  "orange",
  "pink",
  "green",
  "cyan",
  "red",
  "yellow",
  "gray",
] as const;

export interface DocumentParticipant {
  id: string;
  label: string;
  color: (typeof documentParticipantColors)[number];
}

export interface DocumentParticipantsProps {
  participants: readonly DocumentParticipant[];
  label: string;
}

export const documentParticipantColor = (color: DocumentParticipant["color"]): CSSProperties =>
  ({ "--pstdio-document-person-color": `var(--pstdio-tag-${color}, var(--pstdio-tag-gray))` }) as CSSProperties;

const initials = (name: string) => {
  const words = name.trim().split(/\s+/);
  const first = Array.from(words[0] ?? "")[0] ?? "";
  const last = words.length > 1 ? (Array.from(words.at(-1) ?? "")[0] ?? "") : "";
  return first + last;
};

/** The host removes disconnected participants; this component keeps no presence history. */
export const DocumentParticipants = (props: DocumentParticipantsProps) => {
  const { participants, label } = props;
  if (!participants.length) return null;
  const visible = participants.slice(0, 3);
  const remaining = participants.slice(3);
  return (
    <ul className="pstdio-document-participants" aria-label={label}>
      {visible.map((participant) => {
        const identity = participant.label;
        return (
          <Tooltip key={participant.id} content={identity}>
            <li aria-label={identity} style={documentParticipantColor(participant.color)}>
              <Avatar className="pstdio-document-participant-avatar" aria-hidden>
                <AvatarFallback>{initials(identity)}</AvatarFallback>
              </Avatar>
            </li>
          </Tooltip>
        );
      })}
      {remaining.length > 0 ? (
        <Tooltip content={remaining.map((person) => person.label).join(", ")}>
          <li aria-label={remaining.map((person) => person.label).join(", ")}>
            <Avatar className="pstdio-document-participant-avatar" aria-hidden>
              <AvatarFallback>+{remaining.length}</AvatarFallback>
            </Avatar>
          </li>
        </Tooltip>
      ) : null}
    </ul>
  );
};
