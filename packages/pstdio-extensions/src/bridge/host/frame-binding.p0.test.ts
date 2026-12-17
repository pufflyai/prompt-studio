import { expect, test } from "bun:test";
import { createWebviewHostProps } from "../contract/host-props";
import { createFrameBinding } from "./frame-binding";

test("a delayed report cannot reach a refreshed registry for a different document", () => {
  const frame = createFrameBinding();
  const update = (id: string, label?: string) =>
    frame.update(createWebviewHostProps({ resource: { id, type: "document", label } }));
  const first = update("a");
  const pending = {
    method: "placement.setUnsavedChanges",
    bindingRevision: first.bindingRevision,
    params: { unsaved: true },
  };
  let reports = 0;
  const deliver = () => frame.dispatch(pending, () => ++reports);
  update("a", "Renamed");
  expect(deliver()).toBe(1);
  update("b");
  expect(deliver).toThrow("binding changed");
  const reopened = update("a");
  expect(deliver).toThrow("binding changed");
  expect(frame.dispatch({ ...pending, bindingRevision: reopened.bindingRevision }, () => ++reports)).toBe(2);
});
