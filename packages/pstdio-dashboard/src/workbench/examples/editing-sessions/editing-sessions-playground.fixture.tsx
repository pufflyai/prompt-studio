import type { WebviewEditingSession } from "@pstdio/sdk/extensions";
import { ScrollArea, SimpleCard, SimpleCardBody } from "@pstdio/ui";
import { Button as SdkButton } from "@ui-sdk/react/button";
import { Input as SdkInput } from "@ui-sdk/react/input";
import { useEffect, useState, useSyncExternalStore } from "react";
import { WorkbenchThemeProvider } from "../../shell/theme/workbench-theme-provider";
import {
  createEditingSessionsFixture,
  type EditingDocument,
  type EditingSessionsFixture,
} from "./editing-sessions.fixture";

interface EditingViewProps {
  label: string;
  session: WebviewEditingSession<EditingDocument>;
}

const EditingView = (props: EditingViewProps) => {
  const { label, session } = props;
  const { value, revision, savedRevision } = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const [selected, setSelected] = useState(false);
  const [error, setError] = useState("");
  const run = (action: Promise<void>) => {
    setError("");
    void action.catch((error: Error) => setError(error.message));
  };
  return (
    <SimpleCard as="section" aria-label={label} style={{ flex: 1, minWidth: 0 }}>
      <SimpleCardBody>
        <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
          <p className="dashboard-label-body" style={{ fontWeight: 500 }}>
            {label}
          </p>
          <label htmlFor={`${label}-title`} className="dashboard-stack" style={{ gap: "var(--pstdio-space-md)" }}>
            <p className="dashboard-label-small" style={{ fontWeight: 500 }}>
              Title
            </p>
            <SdkInput
              id={`${label}-title`}
              aria-label={`${label} title`}
              data-size="sm"
              value={value.title}
              onChange={(event) => run(session.commit([{ path: ["title"], value: event.target.value }]))}
            />
          </label>
          <output aria-label={`${label} position`}>
            Position: {value.position.x}, {value.position.y}
          </output>
          <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}>
            <SdkButton
              data-size="sm"
              data-variant="outline"
              onClick={() =>
                run(
                  session.preview([
                    { path: ["position", "x"], value: value.position.x + 12 },
                    { path: ["position", "y"], value: value.position.y + 24 },
                  ]),
                )
              }
            >
              Preview move
            </SdkButton>
            <SdkButton data-size="sm" data-variant="outline" onClick={() => run(session.commit())}>
              Commit move
            </SdkButton>
            <SdkButton data-size="sm" data-variant="ghost" onClick={() => run(session.cancel())}>
              Cancel move
            </SdkButton>
          </div>
          <div className="dashboard-row" style={{ gap: "var(--pstdio-space-md)", flexWrap: "wrap" }}>
            <SdkButton data-size="sm" data-variant="ghost" onClick={() => setSelected(!selected)}>
              Select locally
            </SdkButton>
            <output aria-label={`${label} selection`}>{selected ? "Selected" : "Unselected"}</output>
          </div>
          <p className="dashboard-text-small" style={{ color: "var(--ui-muted-foreground)", fontWeight: 400 }}>
            Revision {revision}; saved revision {savedRevision}
          </p>
          {error ? (
            <p role="alert" style={{ color: "var(--pstdio-fg-error)" }}>
              {error}
            </p>
          ) : null}
          <SdkButton data-size="sm" data-variant="outline" onClick={() => run(session.save())}>
            Retry save
          </SdkButton>
        </div>
      </SimpleCardBody>
    </SimpleCard>
  );
};

const SaveControls = (props: { fixture: EditingSessionsFixture }) => {
  const { fixture } = props;
  const state = useSyncExternalStore(fixture.subscribe, fixture.getSnapshot);
  return (
    <SimpleCard as="section" aria-label="Persistence">
      <SimpleCardBody>
        <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-lg)" }}>
          <p className="dashboard-label-body" style={{ fontWeight: 500 }}>
            Persistence
          </p>
          <p>Saves are {state.held ? "held" : "released"}. Edit either shared view while saving is held.</p>
          <div className="dashboard-row" style={{ gap: "var(--pstdio-space-lg)", flexWrap: "wrap" }}>
            <SdkButton data-size="sm" onClick={state.held ? fixture.release : fixture.hold}>
              {state.held ? "Release saves" : "Hold saves"}
            </SdkButton>
            <SdkButton data-size="sm" data-variant="outline" disabled={!state.waiting} onClick={fixture.fail}>
              Fail held saves
            </SdkButton>
          </div>
          <output aria-label="Save counts">
            Started: {state.started}; completed: {state.completed}; held: {state.waiting}
          </output>
          <output aria-label="Saved title">Saved title: {state.saved.main.title}</output>
          <output aria-label="Saved position">
            Saved position: {state.saved.main.position.x}, {state.saved.main.position.y}
          </output>
        </div>
      </SimpleCardBody>
    </SimpleCard>
  );
};

const EditingSessionsDemo = () => {
  const [scene, setScene] = useState<{
    fixture: EditingSessionsFixture;
    sessions: WebviewEditingSession<EditingDocument>[];
  }>();
  const [error, setError] = useState("");
  useEffect(() => {
    const fixture = createEditingSessionsFixture();
    let active = true;
    const opened: WebviewEditingSession<EditingDocument>[] = [];
    const start = async () => {
      for (const document of ["main", "main", "other"] as const) {
        const session = await fixture.open(document);
        if (!active) {
          await session.close();
          return;
        }
        opened.push(session);
      }
      setScene({ fixture, sessions: opened });
    };
    void start().catch((error: Error) => {
      if (active) setError(error.message);
    });
    return () => {
      active = false;
      fixture.release();
      for (const session of opened) void session.close();
    };
  }, []);
  return (
    <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
      {scene ? <SaveControls fixture={scene.fixture} /> : <p>Opening shared views…</p>}
      {error ? <p role="alert">{error}</p> : null}
      <div style={{ display: "flex", alignItems: "stretch", gap: "var(--pstdio-space-xl)", flexWrap: "wrap" }}>
        {scene?.sessions.map((session, index) => (
          <EditingView key={session.id} session={session} label={["View A", "View B", "Other document"][index]} />
        ))}
      </div>
    </div>
  );
};

export const EditingSessionsPlayground = () => {
  const [reset, setReset] = useState(0);
  return (
    <WorkbenchThemeProvider>
      <ScrollArea style={{ height: "100dvh" }}>
        <div
          style={{
            padding: "var(--pstdio-space-2xl)",
            backgroundColor: "var(--ui-background)",
            color: "var(--ui-foreground)",
            minHeight: "100%",
          }}
        >
          <div className="dashboard-stack" style={{ gap: "var(--pstdio-space-xl)" }}>
            <div className="dashboard-row" style={{ gap: "var(--pstdio-space-xl)", justifyContent: "space-between" }}>
              <h1 className="dashboard-label-heading" style={{ fontWeight: 600 }}>
                Shared editing sessions
              </h1>
              <SdkButton data-size="sm" data-variant="outline" onClick={() => setReset(reset + 1)}>
                Reset demo
              </SdkButton>
            </div>
            <p>
              View A and View B share a document. The third view edits a different document. Commit or cancel a move
              from the view that previewed it. Selection stays local.
            </p>
            <EditingSessionsDemo key={reset} />
          </div>
        </div>
      </ScrollArea>
    </WorkbenchThemeProvider>
  );
};
