import { expect, test } from "bun:test";
import type { HostEventPublisher } from "pst-extensions/bridge/host";
import { createWorkbench } from "../../model";
import { liveControls } from "./live-controls";

const guest = () => {
  const received: unknown[] = [];
  let disconnect = () => {};
  const events = {
    emit: ({ payload }: { payload: unknown }) => void received.push(payload),
    onDisconnect: (listener: () => void) => {
      disconnect = listener;
      return () => {};
    },
  } as unknown as HostEventPublisher;
  return { events, received, disconnect: () => disconnect() };
};

test("a controls view and a webview exchange unsaved values only for the resource they both show", () => {
  const live = liveControls(createWorkbench());
  const address = { projectId: "p1", view: "owner.view.properties", resource: { type: "drawing", id: "one" } };
  const canvas = guest();
  const other = guest();
  live.show(address, canvas.events, { x: 1 });
  live.show({ ...address, resource: { type: "drawing", id: "two" } }, other.events, { x: 9 });
  expect(live.channel(address).getShown()).toEqual({ x: 1 });

  const [form, second] = [{}, {}];
  live.channel(address).edit(form, { x: 2 });
  live.channel(address).edit(second, { y: 3 });
  live.channel(address).edit(second, {});
  live.channel(address).edit(form, {});
  live.channel(address).edit(form, {});
  expect(canvas.received).toEqual([
    { view: "owner.view.properties", edits: { x: 2 } },
    { view: "owner.view.properties", edits: { x: 2, y: 3 } },
    { view: "owner.view.properties", edits: { x: 2 } },
    { view: "owner.view.properties", edits: {} },
  ]);
  expect(other.received).toEqual([]);
});

test("a webview that opens during an edit joins it, and one that closes takes its values along", () => {
  const live = liveControls(createWorkbench());
  const address = { view: "owner.view.properties" };
  live.channel(address).edit({}, { x: 2 });
  const canvas = guest();
  live.show(address, canvas.events, { x: 1 });
  expect(canvas.received).toEqual([{ view: "owner.view.properties", edits: { x: 2 } }]);
  canvas.disconnect();
  expect(live.channel(address).getShown()).toEqual({});
});
