import { createContext, type ReactNode, useContext } from "react";
import "./tree-list.css";

const TreeListRowVisibility = createContext(true);
/** Collapse keeps the DOM for its animation while optional row observations stop. */
export const useTreeListRowVisibility = () => useContext(TreeListRowVisibility);

export const TreeListReveal = (props: { open: boolean; children: ReactNode }) => {
  const { open, children } = props;
  const ancestorVisible = useTreeListRowVisibility();
  return (
    <div data-tree-reveal="" data-open={open} inert={!open} aria-hidden={!open}>
      <div>
        <TreeListRowVisibility value={ancestorVisible && open}>{children}</TreeListRowVisibility>
      </div>
    </div>
  );
};
