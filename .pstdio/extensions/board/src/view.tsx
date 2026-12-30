import "@pstdio/ui/style.css";
import { createWebviewClient, defineExtensionView, type GuestHost, openResourceLive } from "@pstdio/sdk/extensions";
import { useWebviewVisibility } from "@pstdio/sdk/extensions/react";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import type { BoardEvents, BoardState, LiveBoard } from "@pstdio/ui/canvas";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { commands } from "../extension";
import { applyChange, type Change, type Shape } from "./model";
import { Surface } from "./surface";

const connect = (host: GuestHost) => {
  const client = createWebviewClient<typeof commands>(host);
  const open: Parameters<typeof LiveBoard>[0]["open"] = (onUpdate) =>
    openResourceLive<BoardState, BoardEvents>(host, { visible: true, onUpdate });
  return { client, open };
};
const Board = (props: ReturnType<typeof connect>) => {
  const { client, open } = props;
  const active = useWebviewVisibility();
  const [stored, accept] = useState<Shape[]>();
  const [staged, stage] = useState<Change[]>([]);
  const [notice, report] = useState("");
  const queue = useRef(Promise.resolve());
  const revision = useRef(0);
  useEffect(() => {
    if (!active) return;
    let closed = false;
    let retry: ReturnType<typeof setTimeout>;
    let stream: ReturnType<typeof client.streams.watch> | undefined;
    const listen = async () => {
      try {
        stream = client.streams.watch();
        for await (const shapes of stream) {
          if (closed) return;
          revision.current++;
          accept(shapes);
          report((value) => (value === "Reconnecting" ? "" : value));
        }
      } finally {
        if (!closed) {
          report("Reconnecting");
          retry = setTimeout(start, 2000);
        }
      }
    };
    const start = () => void listen().catch(() => {});
    start();
    return () => {
      closed = true;
      clearTimeout(retry);
      void stream?.cancel();
    };
  }, [active, client]);
  const change = (edit: Change) => {
    stage((list) => [...list, edit]);
    queue.current = queue.current.then(async () => {
      const version = revision.current;
      try {
        const shapes = await client.commands.save({ change: edit });
        if (revision.current === version) accept(shapes);
        report((value) => (value === "Reconnecting" ? value : ""));
      } catch {
        report("Couldn’t save this change. Check your connection and try again.");
      } finally {
        stage((list) => list.filter((item) => item !== edit));
      }
    });
  };
  const shapes = new Map(stored?.map((s) => [s.id, s]));
  for (const edit of staged) applyChange(shapes, edit);
  if (!stored) return <div role="status">{notice || "Opening board…"}</div>;
  return <Surface active={active} open={open} items={[...shapes.values()]} change={change} status={notice} />;
};
export default defineExtensionView({
  render({ mount, host }) {
    const root = createRoot(mount);
    root.render(
      <ChakraProvider value={psTheme}>
        <Board {...connect(host)} />
      </ChakraProvider>,
    );
    return () => root.unmount();
  },
});
