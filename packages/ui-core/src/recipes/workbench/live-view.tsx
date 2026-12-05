/** @jsxImportSource @emotion/react */
import { createContext, type ReactNode, useContext, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type Mounts = {
  hosts: Map<string, HTMLDivElement>;
  outlets: Map<string, HTMLDivElement>;
};

const MountContext = createContext<Mounts | null>(null);

export const WorkbenchViews = ({ children }: { children: ReactNode }) => {
  const [mounts] = useState<Mounts>(() => ({ hosts: new Map(), outlets: new Map() }));
  return <MountContext.Provider value={mounts}>{children}</MountContext.Provider>;
};

export const WorkbenchViewOutlet = ({ id }: { id: string }) => {
  const mounts = useContext(MountContext);
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const outlet = ref.current;
    if (!mounts || !outlet) return;
    mounts.outlets.set(id, outlet);
    const host = mounts.hosts.get(id);
    if (host) outlet.append(host);
    return () => {
      if (mounts.outlets.get(id) === outlet) mounts.outlets.delete(id);
      if (host?.parentElement === outlet) host.remove();
    };
  }, [mounts, id]);
  return <div ref={ref} css={{ blockSize: "100%", minBlockSize: 0 }} />;
};

export const WorkbenchLiveView = ({ id, children }: { id: string; children: ReactNode }) => {
  const mounts = useContext(MountContext);
  const [host] = useState(() => {
    if (typeof document === "undefined") return null;
    const element = document.createElement("div");
    element.style.height = "100%";
    element.style.minHeight = "0";
    return element;
  });

  // Moving the portal container keeps Lexical history and other view state with the open tab.
  useLayoutEffect(() => {
    if (!mounts || !host) return;
    mounts.hosts.set(id, host);
    mounts.outlets.get(id)?.append(host);
    return () => {
      mounts.hosts.delete(id);
      host.remove();
    };
  }, [mounts, host, id]);

  return host && createPortal(children, host);
};
