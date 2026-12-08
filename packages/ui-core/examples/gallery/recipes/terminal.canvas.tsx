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
  return (
    <Gallery canvasTheme={theme} title="Terminal">
      <div>
        <Button onClick={() => setVisible((value) => !value)}>{visible ? "Hide terminal" : "Show terminal"}</Button>{" "}
        <Button onClick={() => transport.dispatchEvent(new Event("interrupt"))}>Interrupt connection</Button>
      </div>
      <div hidden={!visible}>
        <Terminal
          bridge={bridge}
          theme={terminalTheme(resolveGalleryTheme(theme))}
          autoFocus={false}
          label="Preview terminal"
          active={visible}
        />
      </div>
    </Gallery>
  );
};

export default { title: "Recipes/Terminal" } satisfies CanvasMeta;
export const Session = { render: (_args, { theme }) => <TerminalExample theme={theme} /> } satisfies CanvasFrame;
