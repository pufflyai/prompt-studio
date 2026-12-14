import { poll } from "./poll";
import "@pstdio/ui/style.css";
import { accountEvents, createWebviewClient, defineExtensionView } from "@pstdio/sdk/extensions";
import { useWebviewScope } from "@pstdio/sdk/extensions/react";
import { ChakraProvider, psTheme } from "@pstdio/ui";
import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import type { commands } from "./commands";
import { Dashboard } from "./dashboard";
import type { Section, Snapshot, WindowRange } from "./model";

type FailurePage = Awaited<ReturnType<(typeof commands)["relay.failures"]["run"]>>;

export default defineExtensionView({
  render({ mount, host }) {
    const client = createWebviewClient<typeof commands>(host);
    function ScopedPage() {
      const scope = useWebviewScope(client.queries);
      return <Page key={scope} />;
    }
    const Page = () => {
      const [range, setRange] = useState<WindowRange>("24h");
      const [section, setSection] = useState<Section>("Overview");
      const [snapshot, setSnapshot] = useState<Snapshot>();
      const [error, setError] = useState<string>();
      const [loading, setLoading] = useState(false);
      const refresh = useRef(() => {});
      const [failures, setFailures] = useState<FailurePage>();
      const [failureNote, setFailureNote] = useState<string>();
      const selection = useRef(0);
      useEffect(() => {
        let owner: ReturnType<typeof poll> | undefined;
        let deployment: Snapshot["deployment"];
        const clearFailures = () => {
          selection.current++;
          setFailures(undefined);
          setFailureNote(undefined);
        };
        const publish = (value?: Snapshot) => {
          const next = value?.deployment;
          if (!next || next.id !== deployment?.id || next.managerOrigin !== deployment.managerOrigin) clearFailures();
          deployment = next;
          setSnapshot(value);
          setError(value ? undefined : "Monitoring query unavailable");
        };
        const restart = () => {
          owner?.stop();
          clearFailures();
          setSnapshot(undefined);
          setError(undefined);
          owner = poll(
            client.commands["relay.history"].query({ range, section }),
            publish,
            () => publish(),
            setLoading,
          );
          refresh.current = owner.refresh;
        };
        restart();
        const stopAccount = client.events.subscribe(accountEvents.changed, restart);
        return () => {
          selection.current++;
          stopAccount();
          owner?.stop();
        };
      }, [range, section]);
      const loadFailures = async (before?: string) => {
        const deployment = snapshot?.deployment;
        if (!deployment) return;
        const selected = ++selection.current;
        try {
          const result = await client.commands["relay.failures"]({ range, before });
          if (selected !== selection.current) return;
          if (result.deployment.id !== deployment.id || result.deployment.managerOrigin !== deployment.managerOrigin) {
            setSnapshot(undefined);
            refresh.current();
            throw new Error("Deployment changed");
          }
          setFailures(result);
          setFailureNote(
            result.boundaryLimited
              ? "The source page limit was reached at one timestamp. Inspect that boundary in the log backend for additional entries."
              : undefined,
          );
        } catch {
          if (selected === selection.current) {
            setFailures(undefined);
            setFailureNote("Failure query unavailable");
          }
        }
      };
      return (
        <Dashboard
          snapshot={snapshot}
          error={error}
          loading={loading}
          range={range}
          section={section}
          onRange={setRange}
          onSection={setSection}
          onRefresh={() => refresh.current()}
          failures={failures?.rows}
          failuresNote={failureNote}
          onFailures={() => void loadFailures()}
          onOlder={failures?.next ? () => void loadFailures(failures.next ?? undefined) : undefined}
        />
      );
    };
    const root = createRoot(mount);
    root.render(
      <ChakraProvider value={psTheme}>
        <ScopedPage />
      </ChakraProvider>,
    );
    return () => root.unmount();
  },
});
