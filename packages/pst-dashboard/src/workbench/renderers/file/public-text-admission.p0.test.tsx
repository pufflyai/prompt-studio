import { expect, test } from "bun:test";
import { StrictMode, useEffect } from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import { nativeTextFixture } from "../../extension-host/bridge/native-text-presentation.test-fixture";
import { openFile } from "../../model/controllers/composition/placement-lifecycle-test-support";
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
    open: () => Promise.reject({ code: "source_unavailable", message: "Document unavailable", retryable: false }),
  });
  const Probe = () => {
    const { openingError } = usePublicTextPresentation(connect, true);
    return <span>{openingError}</span>;
  };
  try {
    await act(async () => {
      tree = create(<Probe />);
    });
    expect(tree!.root.findByType("span").children).toEqual(["Document unavailable"]);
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

test.each([
  "stale",
  "live",
  "retry",
  "repeated",
  "persistent",
  "pending",
] as const)("an open editor handles a %s connection failure without leaking a closed-view error", async (scenario) => {
  const environment = globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT?: boolean };
  const previous = environment.IS_REACT_ACT_ENVIRONMENT;
  environment.IS_REACT_ACT_ENVIRONMENT = true;
  const f = nativeTextFixture();
  let tree: ReactTestRenderer | undefined;
  let attempts = 0;
  let result: ReturnType<typeof usePublicTextPresentation>;
  const errors = new Set<string>();
  const connect = () => {
    attempts++;
    if (scenario === "persistent")
      return {
        ...f.connect(),
        open: async () => {
          throw { code: "session_closed", message: "This text view is no longer open" };
        },
      };
    if (scenario === "stale" && attempts === 1) return f.presentation;
    return f.connect();
  };
  const Probe = () => {
    result = usePublicTextPresentation(connect, true);
    if (result.openingError) errors.add(result.openingError);
    return null;
  };
  const settle = async (ready: () => boolean) => {
    while (!ready() && !result.openingError)
      await act(async () => {
        await Bun.sleep(0);
      });
  };
  try {
    if (scenario === "stale") {
      await f.workbench.closePlacement(f.placement.placementIdentity!);
      await f.workbench.navigation.openTarget(openFile("document"));
    }
    await act(async () => {
      tree = create(<Probe />);
    });
    await settle(() => !!result.session);
    if (scenario === "persistent") {
      expect(attempts).toBe(2);
      expect([...errors]).toEqual(["Could not connect to the document."]);
      return;
    }
    if (scenario === "retry") {
      const first = result!.session!;
      f.refuseSubmit(true);
      await act(async () => {
        first.transact((text) => text.insert(text.length, " draft"));
        await expect(first.flush()).rejects.toMatchObject({ code: "source_unavailable" });
        await result.retry();
      });
      expect(result!.openingError).toBe("Write interrupted");
      f.refuseSubmit(false);
      await act(async () => first.retry());
      expect(result!.openingError).toBeUndefined();
      f.setConnectionDisposed(true);
      await act(async () => first.setSelection(null));
      await settle(() => result.session !== first);
      expect(result!.session).not.toBe(first);
      expect(result!.openingError).toBeUndefined();
      expect(f.document.getText("content").toString()).toBe("source draft");
      return;
    }
    if (scenario === "live" || scenario === "pending" || scenario === "repeated") {
      const first = result!.session!;
      f.setConnectionDisposed(true);
      if (scenario === "pending") {
        await act(async () => {
          first.transact((text) => text.insert(text.length, " pending"));
          await expect(first.flush()).rejects.toMatchObject({ code: "session_closed" });
        });
        await settle(() => !first.getSnapshot().pending);
        expect([...errors]).toEqual([]);
        expect(first.getSnapshot().pending).toBe(false);
        expect(f.document.getText("content").toString()).toBe("source pending");
        expect(result!.session).toBe(first);
        expect(first.getSnapshot().text.toString()).toBe("source pending");
        expect(attempts).toBe(1);
        return;
      }
      await act(async () => first.setSelection(null));
      await settle(() => result.session !== first);
      if (scenario === "repeated") {
        const second = result!.session!;
        f.setConnectionDisposed(true);
        await act(async () => second.setSelection(null));
        await settle(() => attempts > 2);
        expect(attempts).toBe(2);
        expect([...errors]).toEqual(["Could not connect to the document."]);
        await act(async () => result.retry());
        expect(result!.session).not.toBe(second);
        expect(result!.openingError).toBeUndefined();
        return;
      }
    }
    expect([...errors]).toEqual([]);
    expect(attempts).toBe(2);
    const session = result!.session!;
    await act(async () => {
      session.transact((text) => text.insert(text.length, " recovered"));
      await session.flush();
    });
    expect(f.document.getText("content").toString()).toBe("source recovered");
    // A real edit on a replacement permits another independent recovery.
    f.setConnectionDisposed(true);
    await act(async () => session.setSelection(null));
    await settle(() => result.session !== session);
    expect(result!.session).not.toBe(session);
    expect([...errors]).toEqual([]);
    expect(attempts).toBe(3);
  } finally {
    if (scenario === "pending") f.workbench.resources.removed(f.placement.resource!);
    await act(async () => tree?.unmount());
    await f.stop();
    environment.IS_REACT_ACT_ENVIRONMENT = previous;
  }
});
