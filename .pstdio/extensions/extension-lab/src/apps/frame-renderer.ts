export const createFrameRenderer = (
  draw: () => void,
  frames = {
    request: (callback: FrameRequestCallback) => window.requestAnimationFrame(callback),
    cancel: (id: number) => window.cancelAnimationFrame(id),
  },
) => {
  let pending: number | undefined;
  let disposed = false;
  const cancel = () => {
    if (pending !== undefined) frames.cancel(pending);
    pending = undefined;
  };
  return {
    /** Draws now, before the browser paints. A resized canvas is empty until then. */
    renderNow() {
      if (disposed) return;
      cancel();
      draw();
    },
    render() {
      if (disposed || pending !== undefined) return;
      pending = frames.request(() => {
        pending = undefined;
        if (!disposed) draw();
      });
    },
    dispose() {
      disposed = true;
      cancel();
    },
  };
};
