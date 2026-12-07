import { Check, ChevronDown, FileText, Terminal } from "lucide-react";
import type { SceneProps } from "./model";
import { duration, progress } from "./motion";
import { timings } from "./presets";

// The study uses the conversation timeline styles and drives the clip from the current frame.
export const ToolTimeline = (props: SceneProps & { expand: number; finish: number }) => {
  const { time, expand, finish } = props;
  const detail = progress(time, expand, duration(props, timings.details, true));
  const done = progress(time, finish, duration(props, timings.toolStatus));
  return (
    <ul className="pstdio-chat-tool-timeline">
      <li className="pstdio-chat-tool-row">
        <div className="pstdio-chat-tool-connector">
          <span className="pstdio-chat-tool-indicator">
            <FileText size={14} strokeWidth={1} />
          </span>
        </div>
        <div className="pstdio-chat-tool-content">
          <div className="pstdio-chat-tool-title">
            <span>Read</span>
            <span className="pstdio-chat-tool-title-text">documentation/guidance/0002-design.md</span>
          </div>
        </div>
      </li>
      <li className="pstdio-chat-tool-row" data-open={detail > 0 || undefined}>
        <div className="pstdio-chat-tool-connector">
          <span className="pstdio-chat-tool-indicator" style={{ position: "relative" }}>
            <Terminal size={14} strokeWidth={1} style={{ position: "absolute", opacity: 1 - done }} />
            <Check size={14} strokeWidth={1} style={{ position: "absolute", opacity: done }} />
          </span>
        </div>
        <div className="pstdio-chat-tool-content">
          <div className="pstdio-chat-tool-title">
            <span>List motion studies</span>
            <span className="pstdio-chat-tool-title-text" style={{ flex: 1 }}>
              design/motion/src
            </span>
            <ChevronDown size={12} style={{ transform: `rotate(${-180 * (1 - detail)}deg)` }} />
          </div>
          <div style={{ height: detail * 112, overflow: "hidden" }}>
            <pre
              className="pstdio-chat-tool-code"
              style={{
                height: 112,
                color: "var(--ui-muted-foreground)",
                background: "var(--pstdio-code-block-background, var(--ui-muted))",
                border: "1px solid var(--pstdio-border-subtle)",
                borderRadius: "var(--ui-radius)",
              }}
            >
              {"$ rg --files design/motion/src/scenes\nchat.tsx\ntools-queue.tsx\npanels.tsx"}
            </pre>
          </div>
        </div>
      </li>
    </ul>
  );
};
