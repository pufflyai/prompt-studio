import type { CSSProperties, ReactNode, Ref } from "react";

/** Moves between navigation levels without remounting their contents. */
export const NavigationTrack = (props: { depth: number; children: ReactNode; ref?: Ref<HTMLDivElement> }) => (
  <div
    ref={props.ref}
    className="pstdio-nested-navigation-track"
    style={{ "--pstdio-nav-depth": props.depth } as CSSProperties}
  >
    {props.children}
  </div>
);
