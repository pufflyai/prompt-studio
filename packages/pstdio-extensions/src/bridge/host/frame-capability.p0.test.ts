import { expect, test } from "bun:test";
import { callFrameCapability, frameDimensionChanged } from "./frame-capability";

test("retained view sizes keep hidden growth and ignore hidden zero measurements", () => {
  let visible = true;
  const sizes: number[] = [];
  const changed = frameDimensionChanged(
    true,
    (size) => sizes.push(size),
    () => visible,
  );
  changed(240);
  visible = false;
  changed(0);
  changed(280);
  visible = true;
  changed(320);
  expect(sizes).toEqual([240, 280, 320]);
});

test("a delayed save from a disconnected frame cannot reach reused handlers after restart", async () => {
  const frame = { isConnected: true, contentWindow: {} } as HTMLIFrameElement;
  const previous = frame.contentWindow;
  let unsaved = true;
  const save = () => {
    unsaved = false;
  };
  Object.assign(frame, { contentWindow: {} });
  expect(await callFrameCapability(frame, frame, previous, save)).toMatchObject({
    ok: false,
    error: { code: "session_closed" },
  });
  expect(unsaved).toBe(true);
  expect(await callFrameCapability(frame, frame, frame.contentWindow, save)).toMatchObject({ ok: true });
  expect(unsaved).toBe(false);
});
