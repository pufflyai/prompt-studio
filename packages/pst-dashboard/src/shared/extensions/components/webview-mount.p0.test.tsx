import { expect, test } from "bun:test";
import { lazy, Suspense, useState } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { WebviewMount } from "./extension-webview-frame";

test("closing a menu during its first import postpones the guest until reopening, then retains it", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const pending = Promise.withResolvers<{ default: typeof WebviewMount }>();
  const Frame = lazy(() => pending.promise);
  let starts = 0;
  const Guest = ({ visible }: { visible: boolean }) => {
    const [guest] = useState(() => ++starts);
    return <iframe title={String(guest)} hidden={!visible} />;
  };
  const menu = (visible: boolean, mountStrategy: "active" | "keep-mounted" = "active") => (
    <Suspense fallback={<span>loading</span>}>
      <Frame
        key={mountStrategy}
        visible={visible}
        placement={{ instanceId: "menu", panelId: "menu", closable: false, mountStrategy }}
      >
        <Guest visible={visible} />
      </Frame>
    </Suspense>
  );
  let root!: ReactTestRenderer;
  try {
    await act(async () => {
      root = create(menu(true));
    });
    expect(root.root.findByType("span").children).toEqual(["loading"]);
    await act(async () => root.update(menu(false)));
    await act(async () => pending.resolve({ default: WebviewMount }));
    expect(starts).toBe(0);
    await act(async () => root.update(menu(true)));
    const guest = root.root.findByType("iframe");
    await act(async () => root.update(menu(false)));
    expect(root.root.findByType("iframe")).toBe(guest);
    expect(guest.props.hidden).toBe(true);
    await act(async () => root.update(menu(true)));
    expect(root.root.findByType("iframe")).toBe(guest);
    expect(starts).toBe(1);

    await act(async () => root.update(menu(false, "keep-mounted")));
    expect(starts).toBe(2);
    expect(root.root.findByType("iframe").props.hidden).toBe(true);

    await act(async () =>
      root.update(
        <Frame visible={false} statusWidget>
          <Guest visible={false} />
        </Frame>,
      ),
    );
    expect(starts).toBe(3);
  } finally {
    await act(async () => root?.unmount());
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
