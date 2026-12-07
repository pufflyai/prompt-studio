import {
  createContext,
  type HTMLAttributes,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { createUiToaster } from "./create-ui-toaster";
import { PortalContainerContext, type PortalContainerRef } from "./portal-container";

export interface UiScope {
  root: RefObject<HTMLDivElement | null>;
  active: boolean;
  toaster: ReturnType<typeof createUiToaster>;
}
const UiScopeContext = createContext<UiScope | null>(null);
const UiScopeViewActivityContext = createContext({ active: true, revision: 0, owned: false });
interface PortalOwner {
  container: RefObject<HTMLDivElement | null>;
  modalContainer: PortalContainerRef;
}
const UiScopePortalContext = createContext<PortalOwner | null>(null);

/** Keeps window overlays and imperative component feedback inside their owning surface. */
export const UiScopeProvider = (props: { active: boolean; children: ReactNode }) => {
  const { active, children } = props;
  const parent = useContext(UiScopeContext);
  const root = useRef<HTMLDivElement>(null);
  const [toaster] = useState(createUiToaster);
  return (
    <UiScopeContext value={{ root, active: active && (parent?.active ?? true), toaster }}>
      <UiScopePortalContext value={null}>{children}</UiScopePortalContext>
    </UiScopeContext>
  );
};

/** Retained views own overlay visibility independently of their suspended React content. */
export const UiScopeActivity = (props: { active: boolean; children: ReactNode }) => {
  const { active, children } = props;
  const scope = useUiScope();
  const parent = useContext(UiScopeViewActivityContext);
  const modalContainer = useContext(PortalContainerContext);
  const parentContainer = useDefaultPortalContainer();
  const [portal, setPortal] = useState<HTMLDivElement | null>(null);
  // Activity detaches refs while hidden; the retained portal still owns its unfinished content.
  const attachPortal = (node: HTMLDivElement | null) => {
    if (node) setPortal(node);
  };
  // A suspended child can miss the inactive render; retain that dismissal until it resumes.
  const [activity, setActivity] = useState({ active, revision: 0 });
  if (activity.active !== active) {
    setActivity({ active, revision: activity.revision + Number(!active) });
  }
  const enabled = active && parent.active && (scope?.active ?? true);
  return (
    <UiScopeViewActivityContext
      value={{ active: parent.active && active, revision: parent.revision + activity.revision, owned: true }}
    >
      <UiScopeContext value={scope ? { ...scope, active: enabled } : null}>
        <UiScopePortalContext value={{ container: { current: portal }, modalContainer }}>
          {children}
        </UiScopePortalContext>
      </UiScopeContext>
      <SurfacePortal container={parentContainer}>
        <div
          ref={attachPortal}
          data-ui-view-overlays=""
          style={{ display: enabled ? "contents" : "none" }}
          hidden={!enabled}
          inert={!enabled}
        />
      </SurfacePortal>
    </UiScopeViewActivityContext>
  );
};

/** Owns focus and popup placement for this themed surface. */
export const UiScopeRoot = ({ children, style, ...attributes }: HTMLAttributes<HTMLDivElement>) => {
  const scope = useUiScope();
  const fallbackRoot = useRef<HTMLDivElement>(null);
  const container = scope?.root ?? fallbackRoot;
  const modalContainer = useContext(PortalContainerContext);
  return (
    <div
      {...attributes}
      ref={container}
      data-ui-scope={scope ? "" : undefined}
      hidden={scope ? !scope.active : false}
      inert={scope ? !scope.active : false}
      style={{ height: "100%", width: "100%", minHeight: 0, minWidth: 0, position: "relative", ...style }}
    >
      <UiScopePortalContext value={{ container, modalContainer }}>{children}</UiScopePortalContext>
    </div>
  );
};

export const useUiScope: () => UiScope | null = () => useContext(UiScopeContext);

// View navigation dismisses overlays; suspending the whole surface preserves its unfinished work.
export const useUiScopeViewActivity = () => useContext(UiScopeViewActivityContext);

const useDefaultPortalContainer = () => {
  const scope = useUiScope();
  const owner = useContext(UiScopePortalContext);
  const modalContainer = useContext(PortalContainerContext);
  // A deeper modal owns its choices; a boundary inside that modal owns their visibility.
  if (modalContainer && modalContainer !== owner?.modalContainer) return modalContainer;
  return owner?.container ?? modalContainer ?? scope?.root;
};

/** Portal destination for controls that accept a mounted element. */
export const useUiPortalContainer = () => {
  const owner = useDefaultPortalContainer();
  const [container, setContainer] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setContainer(owner?.current ?? null);
  }, [owner]);
  return container;
};

interface PortalProps {
  children?: ReactNode;
  container?: PortalContainerRef;
  disabled?: boolean;
}

const SurfacePortal = ({ children, container, disabled }: PortalProps) => {
  const [target, setTarget] = useState<HTMLElement | null>(() => container?.current ?? null);
  useEffect(() => {
    setTarget(container?.current ?? null);
  }, [container]);

  if (disabled || typeof document === "undefined") return children;
  return createPortal(children, target ?? document.body);
};

/** Defaults to the closest modal, view or surface owner or the standalone document body. */
export const Portal = (props: PortalProps) => {
  const container = useDefaultPortalContainer();
  return <SurfacePortal {...props} container={props.container ?? container} />;
};
