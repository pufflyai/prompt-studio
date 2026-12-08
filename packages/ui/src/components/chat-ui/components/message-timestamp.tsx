import { Text } from "@chakra-ui/react";
import { useSyncExternalStore } from "react";
import { Tooltip } from "@/components/primitives/tooltip";
import type { SessionMessage } from "./message-types";

const units = [
  { milliseconds: 365 * 24 * 60 * 60_000, label: "yr" },
  { milliseconds: 30 * 24 * 60 * 60_000, label: "mo" },
  { milliseconds: 24 * 60 * 60_000, label: "day" },
  { milliseconds: 60 * 60_000, label: "hr" },
  { milliseconds: 60_000, label: "min" },
];

const validTimestamp = (value: number | undefined): value is number =>
  value !== undefined && Number.isFinite(new Date(value).getTime());

const formatRelativeTimestamp = (timestamp: number, now: number) => {
  const age = Math.max(0, now - timestamp);
  const unit = units.find(({ milliseconds }) => age >= milliseconds);
  if (!unit) return "Just now";
  const count = Math.floor(age / unit.milliseconds);
  const label = unit.label === "day" && count > 1 ? "days" : unit.label;
  return `${count} ${label} ago`;
};

export const getMessageTimestampLabel = (message: SessionMessage, now = Date.now()) => {
  if (message.delivery === "unsent") return "Not sent";
  return validTimestamp(message.createdAt) ? formatRelativeTimestamp(message.createdAt, now) : "";
};

export const formatExactMessageTimestamp = (timestamp: number, locale?: string, timeZone?: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "long", timeZone }).format(timestamp);

// Virtual rows share a clock, and a label rerenders only when its relative text changes.
const listeners = new Set<() => void>();
let timer: ReturnType<typeof setInterval> | undefined;
const observeTime = (listener: () => void) => {
  listeners.add(listener);
  timer ??= setInterval(() => {
    for (const update of listeners) update();
  }, 15_000);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) {
      clearInterval(timer);
      timer = undefined;
    }
  };
};

const RelativeTime = ({ message, timestamp }: { message: SessionMessage; timestamp: number }) => {
  const readLabel = () => getMessageTimestampLabel(message);
  const label = useSyncExternalStore(observeTime, readLabel, readLabel);
  const exact = formatExactMessageTimestamp(timestamp);
  return (
    <Tooltip content={exact}>
      <Text as="span" tabIndex={0} textStyle="label/XS/regular" color="fg.muted" whiteSpace="nowrap">
        <time dateTime={new Date(timestamp).toISOString()}>{label}</time>
      </Text>
    </Tooltip>
  );
};

export const MessageTimestamp = ({ message }: { message: SessionMessage }) => {
  if (message.delivery === "unsent") {
    return (
      <Text textStyle="label/XS/regular" color="fg.muted">
        {getMessageTimestampLabel(message)}
      </Text>
    );
  }
  if (!validTimestamp(message.createdAt)) return null;
  return <RelativeTime message={message} timestamp={message.createdAt} />;
};
