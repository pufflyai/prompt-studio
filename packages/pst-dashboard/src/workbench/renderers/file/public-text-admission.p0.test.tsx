import { expect, test } from "bun:test";
import { StrictMode, useEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { nativeTextFixture } from "../../extension-host/bridge/native-text-presentation.test-fixture";
import { usePublicTextPresentation } from "./use-public-text-presentation";

test("native text admits once through a StrictMode mount and still closes on unmount", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const fixture = nativeTextFixture();
  let tree: ReactTestRenderer | undefined;
  const Probe = () => {
    const { session } = usePublicTextPresentation(fixture.connect, true);
    return <span>{session ? "ready" : "opening"}</span>;
  };
  try {
    await act(async () => {
      tree = create(
        <StrictMode>
          <Probe />
        </StrictMode>,
      );
    });
    while (JSON.stringify(tree!.toJSON()).includes("opening"))
      await act(async () => {
        await Bun.sleep(0);
      });
    expect(fixture.calls.filter((call) => call === "open")).toHaveLength(1);
    expect(fixture.calls).not.toContain("disconnect");
    await act(async () => tree!.unmount());
    tree = undefined;
    await fixture.workbench.dispose();
    expect(fixture.calls).toContain("disconnect");
  } finally {
    await act(async () => tree?.unmount());
    await fixture.stop();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("a public text admission reports the message of a structured failure", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const fixture = nativeTextFixture();
  let tree: ReactTestRenderer | undefined;
  const connect = () => ({
    ...fixture.connect(),
    open: () => Promise.reject({ code: "session_closed", message: "The text connection closed", retryable: false }),
  });
  const Probe = () => {
    const { openingError } = usePublicTextPresentation(connect, true);
    return <span>{openingError}</span>;
  };
  try {
    await act(async () => {
      tree = create(<Probe />);
    });
    expect(tree!.root.findByType("span").children).toEqual(["The text connection closed"]);
  } finally {
    await act(async () => tree?.unmount());
    await fixture.stop();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});

test("returning to a retained note edits the admitted document without another backend round trip", async () => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const fixture = nativeTextFixture();
  let tree: ReactTestRenderer | undefined;
  type Session = NonNullable<ReturnType<typeof usePublicTextPresentation>["session"]>;
  const firstSession = Promise.withResolvers<Session>();
  const replacement = Promise.withResolvers<Session>();
  let admitted: Session | undefined;
  const Probe = ({ open }: { open: boolean }) => {
    const { session, presentation } = usePublicTextPresentation(fixture.connect, open);
    useEffect(() => {
      if (!session) return;
      if (admitted && admitted !== session) replacement.resolve(session);
      admitted = session;
      firstSession.resolve(session);
    }, [session]);
    return (
      <span>
        {open && session && presentation.owns(session) && !session.getSnapshot().closing ? "ready" : "waiting"}
      </span>
    );
  };
  try {
    await act(async () => {
      tree = create(<Probe open />);
    });
    await act(async () => {
      await fixture.entered;
    });
    const first = await firstSession.promise;
    fixture.holdConnection();
    await act(async () => tree!.update(<Probe open={false} />));
    await act(async () => tree!.update(<Probe open />));
    expect(tree!.root.findByType("span").children).toEqual(["ready"]);
    expect(admitted).toBe(first);
    await act(async () => first.transact((text) => text.insert(text.length, " immediate")));
    expect(first.getSnapshot().text.toString()).toBe("source immediate");
    await first.flush();
    expect(fixture.document.getText("content").toString()).toBe("source immediate");
    expect(fixture.calls.filter((op) => op === "connect")).toHaveLength(1);
    expect(fixture.calls).not.toContain("disconnect");

    // A real placement close runs its guard even when the host DOM is retained.
    fixture.resume();
    await act(async () => first.close());
    await act(async () => tree!.update(<Probe open={false} />));
    await act(async () => tree!.update(<Probe open />));
    await act(async () => {
      await fixture.waitConnections(2);
    });
    expect(await replacement.promise).not.toBe(first);
    expect(tree!.root.findByType("span").children).toEqual(["ready"]);
  } finally {
    fixture.resume();
    await act(async () => tree?.unmount());
    await fixture.stop();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
