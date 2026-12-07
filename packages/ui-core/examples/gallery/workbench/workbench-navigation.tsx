import { Button, Tree, TreeItem, TreeItemLabel } from "@pstdio/ui-core/components";
import {
  hasDraggedTreeNode,
  NavigationBackButton,
  NavigationTrack,
  Panel,
  readDraggedTreeNodeId,
  WorkbenchIconButton,
  WorkbenchToolbar,
  writeDraggedTreeNodeId,
} from "@pstdio/ui-core/workbench";
import { MessageSquare, Pin, Search } from "lucide-react";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { WorkbenchScroll } from "./workbench-content";
import type { Resource } from "./workbench-model";

interface WorkbenchNavigationProps {
  resources: Resource[];
  onOpenSession: (id: string) => void;
  onBrowse: () => void;
  children: ReactNode;
}

export const WorkbenchNavigation = ({ resources, onOpenSession, onBrowse, children }: WorkbenchNavigationProps) => {
  const [sessionsOpen, setSessionsOpen] = useState(false);
  const [pinned, setPinned] = useState<string[]>([]);
  const [overPinTarget, setOverPinTarget] = useState(false);
  const requestedFocus = useRef(false);
  const sessionsButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const sessions = resources.filter(({ kind }) => kind === "session");

  const navigate = (next: boolean) => {
    requestedFocus.current = true;
    setSessionsOpen(next);
  };
  useLayoutEffect(() => {
    if (!requestedFocus.current) return;
    requestedFocus.current = false;
    (sessionsOpen ? backButton : sessionsButton).current?.focus({ preventScroll: true });
  }, [sessionsOpen]);

  return (
    <Panel
      navigation
      aria-label="Project navigation"
      header={
        <WorkbenchToolbar bordered>
          <WorkbenchIconButton aria-label="Search" onClick={onBrowse}>
            <Search aria-hidden="true" />
          </WorkbenchIconButton>
        </WorkbenchToolbar>
      }
      onKeyDown={(event) => {
        if (sessionsOpen && event.key === "Escape" && !event.defaultPrevented) {
          event.preventDefault();
          navigate(false);
        }
      }}
    >
      <NavigationTrack depth={sessionsOpen ? 1 : 0}>
        <section className="pstdio-nested-navigation-page" inert={sessionsOpen}>
          <div className="pstdio-nested-navigation-header">
            <Button ref={sessionsButton} data-variant="ghost" onClick={() => navigate(true)}>
              <MessageSquare aria-hidden data-pstdio-icon="small" />
              Sessions
            </Button>
          </div>
          {children}
        </section>
        <section className="pstdio-nested-navigation-page" inert={!sessionsOpen}>
          <div className="pstdio-nested-navigation-header">
            <NavigationBackButton ref={backButton} label="Back to project" onClick={() => navigate(false)} />
          </div>
          <WorkbenchScroll label="Sessions">
            <Tree
              aria-label="Sessions"
              className="pstdio-tree"
              data-flat
              items={[
                ...(!pinned.length ? [{ value: "pin-placeholder", label: "Drop a session here" }] : []),
                ...sessions.map(({ id, title }) => ({ value: id, label: title })),
              ]}
              onAction={(id) => {
                if (sessions.some((session) => session.id === id)) onOpenSession(id);
              }}
            >
              {!pinned.length && (
                <TreeItem
                  value="pin-placeholder"
                  className="pstdio-navigation-drop-target"
                  data-drop-active={overPinTarget || undefined}
                  onDragOver={(event) => {
                    if (!hasDraggedTreeNode(event.dataTransfer)) return;
                    event.preventDefault();
                    event.dataTransfer.dropEffect = "move";
                    setOverPinTarget(true);
                  }}
                  onDragLeave={() => setOverPinTarget(false)}
                  onDrop={(event) => {
                    setOverPinTarget(false);
                    const id = readDraggedTreeNodeId(event.dataTransfer);
                    if (!id || !sessions.some((session) => session.id === id)) return;
                    event.preventDefault();
                    setPinned((items) => [...new Set([...items, id])]);
                  }}
                >
                  <TreeItemLabel>
                    <Pin aria-hidden data-pstdio-icon="small" />
                    Drop a session here
                  </TreeItemLabel>
                </TreeItem>
              )}
              {sessions.map(({ id, title }) => (
                <TreeItem
                  key={id}
                  value={id}
                  label={title}
                  draggable={!pinned.includes(id)}
                  onDragStart={(event) => {
                    if (pinned.includes(id)) return;
                    writeDraggedTreeNodeId(event.dataTransfer, id);
                    event.dataTransfer.effectAllowed = "move";
                  }}
                  onDragEnd={() => setOverPinTarget(false)}
                >
                  <TreeItemLabel>
                    {pinned.includes(id) ? (
                      <Pin aria-hidden data-pstdio-icon="small" />
                    ) : (
                      <MessageSquare aria-hidden data-pstdio-icon="small" />
                    )}
                    {title}
                  </TreeItemLabel>
                </TreeItem>
              ))}
            </Tree>
          </WorkbenchScroll>
        </section>
      </NavigationTrack>
    </Panel>
  );
};
