import { type AnchorEvent, intersect, type Rect, type TrackingMode, watchAnchor } from "./anchor";
import type { Tour } from "./model";

export function followTarget(
  step: Tour["steps"][number],
  send: (message: AnchorEvent) => void,
  mode: TrackingMode = "active",
) {
  if (!step.view) return watchAnchor(step.target, send, mode);

  const selector = `[data-workbench-view="${CSS.escape(step.view)}"] iframe`;
  let current: HTMLIFrameElement | null = null;
  let bounds: Rect | null = null;
  let inside: Rect | null = null;
  let port: MessagePort | undefined;
  const place = () => {
    if (!current || !bounds || !inside) return send({ rect: null });
    const { x, y, width, height } = inside;
    if (![x, y, width, height].every(Number.isFinite) || x < 0 || y < 0 || width <= 0 || height <= 0)
      return send({ rect: null });
    const frame = current.getBoundingClientRect();
    send({
      rect: intersect(bounds, {
        x: frame.x + current.clientLeft + x,
        y: frame.y + current.clientTop + y,
        width,
        height,
      }),
    });
  };
  const detach = () => {
    port?.postMessage("stop");
    port?.close();
    port = undefined;
    inside = null;
  };
  const connect = () => {
    detach();
    place();
    if (!current?.contentWindow) return;
    const channel = new MessageChannel();
    port = channel.port1;
    port.onmessage = ({ data }) => {
      if (port !== channel.port1 || !data) return;
      if (data.clicked === true) send({ clicked: true });
      else if (data.invalid === true) send({ invalid: true });
      else {
        inside = data.rect;
        place();
      }
    };
    current.contentWindow.postMessage({ kind: "psdev.tour", target: step.target, mode }, "*", [channel.port2]);
  };
  const stop = watchAnchor(
    selector,
    (message, element) => {
      if (!("rect" in message)) return;
      bounds = message.rect;
      const frame = bounds && element instanceof HTMLIFrameElement ? element : null;
      if (frame === current) return place();
      current?.removeEventListener("load", connect);
      current = frame;
      current?.addEventListener("load", connect);
      connect();
    },
    mode,
  );
  return () => {
    stop();
    current?.removeEventListener("load", connect);
    detach();
  };
}
