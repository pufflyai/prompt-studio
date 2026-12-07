import { type RefObject, useState } from "react";
import { useUiPortalContainer } from "@/utils/ui-scope";

export const useSearchableMenuContainer = (portalled: boolean, explicit?: RefObject<HTMLElement | null>) => {
  const surface = useUiPortalContainer();
  const [inline, setInline] = useState<HTMLDivElement | null>(null);
  if (portalled) return { container: explicit?.current ?? surface };
  // SDK popups inherit an enclosing portal by default. Give inline menus an outlet inside their owner.
  return { container: inline, inlineOutlet: <div ref={setInline} style={{ display: "contents" }} /> };
};
