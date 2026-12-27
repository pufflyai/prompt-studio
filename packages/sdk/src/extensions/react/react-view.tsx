import type { WebviewHostProps } from "pst-api-contracts/extension-kernel";
import { type ComponentType, createElement, type ReactElement, useSyncExternalStore } from "react";
import { defineExtensionView, type ExtensionViewRenderContext } from "../define-extension-view";
import { createWebviewQueryClient } from "../webview-query";

export type ReactViewProps<Props = WebviewHostProps> = Omit<
  ExtensionViewRenderContext<Props>,
  "mount" | "propsStore"
> & {
  props: Props;
};

type MountRoot = (mount: HTMLElement) => { render(node: ReactElement): void; unmount(): void };

/** A single React root lives for the lifetime of the isolated extension view. */
export const createReactView = <Props = WebviewHostProps>(
  Screen: ComponentType<ReactViewProps<Props>>,
  createRoot?: MountRoot,
) =>
  defineExtensionView<Props>({
    async render(context) {
      const { host, files, page, propsStore, t } = context;
      const root = (createRoot ?? (await import("react-dom/client")).createRoot)(context.mount);
      const queries = createWebviewQueryClient(host);
      const View = () => {
        const props = useSyncExternalStore(propsStore.subscribe, propsStore.get, propsStore.get);
        return createElement(Screen, { props, host, files, page, locale: context.locale, t });
      };
      const dispose = () => {
        try {
          root.unmount();
        } finally {
          queries.dispose();
        }
      };
      try {
        root.render(createElement(View));
      } catch (error) {
        dispose();
        throw error;
      }
      return dispose;
    },
  });
