import { resourceKey, type WebviewHostProps } from "pstdio-api-contracts/extension-kernel";
import { type RefObject, useLayoutEffect, useRef, useState } from "react";
import type { HostApi, HostCapabilityRequest } from "../contract";
import { createWebviewHostProps } from "../contract/host-props";

// A guest can send a call before it receives a new resource via propsUpdate.
// Keep the binding revision private to the transport, including A → B → A.
export const createFrameBinding = () => {
  let key: string | undefined;
  let revision = 0;
  return {
    update(props: WebviewHostProps) {
      const next = JSON.stringify([
        props.projectId,
        resourceKey(props.resource),
        props.resource?.device?.ownerId,
        props.resource?.device?.id,
      ]);
      if (key !== next) revision++;
      key = next;
      return { props, bindingRevision: revision };
    },
    dispatch<T>(request: HostCapabilityRequest, call: () => T) {
      if (request.method === "placement.setUnsavedChanges" && request.bindingRevision !== revision)
        throw Object.assign(new Error("The editor binding changed"), { code: "session_closed" });
      return call();
    },
  };
};

export const useFrameBinding = (
  props: Partial<WebviewHostProps> & Record<string, unknown>,
  initialized: RefObject<boolean>,
  remote: RefObject<Pick<HostApi, "propsUpdate"> | null>,
) => {
  const [binding] = useState(createFrameBinding);
  const [initial] = useState(() => binding.update(createWebviewHostProps(props)));
  const propsRef = useRef(initial);
  useLayoutEffect(() => {
    propsRef.current = binding.update(createWebviewHostProps(props));
    if (initialized.current) remote.current?.propsUpdate(propsRef.current);
  }, [binding, props, initialized, remote]);
  return { binding, propsRef };
};
