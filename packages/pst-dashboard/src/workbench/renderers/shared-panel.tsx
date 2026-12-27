import { Box } from "@chakra-ui/react";
import { UiScopeActivity } from "@pstdio/ui";
import {
  Activity,
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { type WorkbenchPanelRenderInput, workbenchPanelRegions } from "../model";
import { movePanelHost } from "../shell/region/move-panel-host";

interface SharedPanelEntry {
  /** The view that shows the panel. A panel without one waits for the next document. */
  owner?: string;
  slot: HTMLElement;
  visible: boolean;
  content: ReactNode;
}

interface SharedPanels {
  show(key: string, entry: SharedPanelEntry): void;
  release(key: string, owner: string): void;
  park(slot: HTMLElement): void;
}
const SharedPanelContext = createContext<SharedPanels | null>(null);

const SharedPanelHost = ({ owner, slot, visible, content }: SharedPanelEntry) => {
  // The portal target is stable for the life of the panel. Only its DOM parent moves.
  const [host] = useState(() => {
    const node = document.createElement("div");
    node.style.display = "contents";
    return node;
  });
  useLayoutEffect(() => movePanelHost(host, slot), [host, slot]);
  useEffect(
    () => () => {
      if (!host.hasChildNodes()) host.remove();
    },
    [host],
  );
  return createPortal(
    <Activity mode={owner ? "visible" : "hidden"}>
      <UiScopeActivity active={visible}>{content}</UiScopeActivity>
    </Activity>,
    host,
  );
};

/** Each open document has its own view. This keeps the panel they share, such as a file tree, mounted between them. */
export const SharedPanelProvider = ({ projectId, children }: { projectId?: string; children: ReactNode }) => {
  const [entries, setEntries] = useState<Record<string, SharedPanelEntry>>({});
  const parking = useRef<HTMLDivElement>(null);
  const [panels] = useState<SharedPanels>(() => ({
    show: (key, entry) =>
      setEntries((previous) => {
        const current = previous[key];
        // A hidden view must not take the panel from the one on screen.
        if (current?.owner && current.owner !== entry.owner && !entry.visible) return previous;
        const used = Object.entries(previous).filter(([id, { owner }]) => id === key || owner);
        return { ...Object.fromEntries(used), [key]: entry };
      }),
    release: (key, owner) =>
      setEntries((previous) =>
        previous[key]?.owner === owner ? { ...previous, [key]: { ...previous[key], owner: undefined } } : previous,
      ),
    park: (slot) => {
      for (const child of [...slot.children]) movePanelHost(child as HTMLElement, parking.current);
    },
  }));
  // Runs before the next project's views show their panels.
  // biome-ignore lint/correctness/useExhaustiveDependencies: Panels belong to the project that opened them.
  useLayoutEffect(() => () => setEntries({}), [projectId]);
  return (
    <SharedPanelContext value={panels}>
      <Box ref={parking} display="none" aria-hidden="true" inert />
      {children}
      {Object.entries(entries).map(([key, entry]) => (
        <SharedPanelHost key={key} {...entry} />
      ))}
    </SharedPanelContext>
  );
};

/** The panel renders outside its view, so using it has to select that view as the view's own content does. */
const selectView = ({ workbench, instance, panel }: WorkbenchPanelRenderInput) => {
  const { instanceId } = instance;
  if (workbench.pages.getContent()?.widgetId !== instanceId) {
    const layout = workbench.layout.getLayout();
    if (layout.activeWidgetId !== instanceId) workbench.layout.activatePanel(instanceId);
  }
  const region = workbenchPanelRegions.find((id) => id === panel.region);
  if (region) workbench.focus.setActiveRegion(region);
};

const SharedPanelSlot = (props: {
  id: string;
  panels: SharedPanels;
  input: WorkbenchPanelRenderInput;
  children: ReactNode;
}) => {
  const { panels, id: key, input, children } = props;
  const owner = useId();
  const slot = useRef<HTMLDivElement>(null);
  const [ref] = useState(() => (node: HTMLDivElement | null) => {
    if (!node && slot.current) panels.park(slot.current);
    slot.current = node;
  });
  useLayoutEffect(() => {
    if (!slot.current) return;
    panels.show(key, {
      owner,
      slot: slot.current,
      visible: input.visible !== false,
      content: (
        <Box
          display="contents"
          onPointerDown={() => selectView(input)}
          onFocusCapture={(event) => {
            // A menu that opens from the panel renders elsewhere and must not select the view.
            if (event.currentTarget.contains(event.target)) selectView(input);
          }}
        >
          {children}
        </Box>
      ),
    });
  });
  useLayoutEffect(() => () => panels.release(key, owner), [panels, key, owner]);
  return <div ref={ref} style={{ display: "contents" }} />;
};

/** Views with the same `shareKey` show one panel. Without a key the panel belongs to its view alone. */
export const SharedPanel = (props: { shareKey?: string; input: WorkbenchPanelRenderInput; children: ReactNode }) => {
  const { shareKey, input, children } = props;
  const panels = useContext(SharedPanelContext);
  if (!panels || !shareKey) return children;
  return (
    <SharedPanelSlot key={shareKey} id={shareKey} panels={panels} input={input}>
      {children}
    </SharedPanelSlot>
  );
};
