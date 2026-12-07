import { LoaderCircle } from "lucide-react";
import { useEffect, useState } from "react";
import "./chat-message-chrome.css";

// Compact, unit-dropping elapsed format: "4s", "48s", "10m 20s", "1h 04m".
const formatElapsed = (totalSeconds: number) => {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  if (seconds < 60) return `${seconds}s`;

  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ${String(seconds % 60).padStart(2, "0")}s`;

  const hours = Math.floor(minutes / 60);
  return `${hours}h ${String(minutes % 60).padStart(2, "0")}m`;
};

interface WorkingIndicatorProps {
  startedAt?: number;
  hidden?: boolean;
}

// Keep the elapsed clock in the workspace header for the active conversation.
export const WorkingIndicator = (props: WorkingIndicatorProps) => {
  const { startedAt, hidden = false } = props;
  const [mountedAt] = useState(Date.now);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    if (hidden) return;

    const updateElapsed = () => setNow(Date.now());
    updateElapsed();
    const timer = setInterval(updateElapsed, 1000);
    return () => clearInterval(timer);
  }, [hidden]);

  if (hidden) return null;

  return (
    <div className="pstdio-chat-working" role="status" aria-label="Agent working" aria-live="off">
      <LoaderCircle className="pstdio-chat-working-spinner" size={12} aria-hidden />
      <span>{formatElapsed((now - (startedAt ?? mountedAt)) / 1000)}</span>
    </div>
  );
};
