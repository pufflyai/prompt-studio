/** @jsxImportSource @emotion/react */
import "@pstdio/ui-core/terminal.css";
import type { CanvasFrame, CanvasMeta, CanvasTheme } from "@pstdio/canvas";
import { Terminal, type TerminalBridge, terminalTheme } from "@pstdio/ui-core/terminal";
import { Button } from "@ui-sdk/react/button";
import { useState } from "react";
import { Gallery } from "../gallery-frame";
import { resolveGalleryTheme } from "../gallery-theme";

const TerminalExample = ({ theme }: { theme: CanvasTheme }) => {
  const [transport] = useState(() => new EventTarget());
  const [visible, setVisible] = useState(true);
  const [bridge] = useState<TerminalBridge>(() => ({
    async openSession() {
      const encoder = new TextEncoder();
      const output = new Set<(chunk: Uint8Array) => void>();
      return {
        id: "preview",
        write(data) {
          if (typeof data === "string")
            for (const listener of output) listener(encoder.encode(data.replaceAll("\r", "\r\n$ ")));
        },
        resize() {},
        kill() {},
        onData(listener) {
          output.add(listener);
          listener(encoder.encode("\u001b[32mPreview terminal\u001b[0m\r\n$ "));
          return () => output.delete(listener);
        },
        onExit: () => () => {},
        onError(listener) {
          const fail = () => listener({ message: "The connection was interrupted." });
          transport.addEventListener("interrupt", fail);
          return () => transport.removeEventListener("interrupt", fail);
        },
      };
    },
  }));
  const [short, setShort] = useState(false);
  const [shortLifecycle, setShortLifecycle] = useState<string[]>([]);
  const [exited, setExited] = useState(false);
  const [shortBridge] = useState<TerminalBridge>(() => ({
    async openSession(request) {
      const session = await bridge.openSession(request);
      let delivered = false;
      return {
        ...session,
        onExit(listener) {
          if (!delivered) {
            delivered = true;
            listener({ code: 0, signal: null });
          }
          return () => {};
        },
      };
    },
  }));
  return (
    <Gallery canvasTheme={theme} title="Terminal">
      <div>
        <Button onClick={() => setVisible((value) => !value)}>{visible ? "Hide terminal" : "Show terminal"}</Button>{" "}
        <Button onClick={() => transport.dispatchEvent(new Event("interrupt"))}>Interrupt connection</Button>{" "}
        <Button onClick={() => setShort(true)} disabled={short}>
          Run short command
        </Button>
      </div>
      <div hidden={!visible}>
        <Terminal
          key={short ? "short" : "interactive"}
          bridge={short ? shortBridge : bridge}
          theme={terminalTheme(resolveGalleryTheme(theme))}
          autoFocus={false}
          label="Preview terminal"
          active={visible}
          onSessionOpen={() => {
            if (short) setShortLifecycle((steps) => [...steps, "Opened"]);
          }}
          onSessionExit={() => {
            setExited(true);
            if (short) setShortLifecycle((steps) => [...steps, "Completed"]);
          }}
        />
      </div>
      {exited && <output>Command completed. {shortLifecycle.join(" → ")}</output>}
    </Gallery>
  );
};

export default { title: "Recipes/Terminal" } satisfies CanvasMeta;
export const Session = { render: (_args, { theme }) => <TerminalExample theme={theme} /> } satisfies CanvasFrame;
