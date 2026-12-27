import type { createLucideIcon, LucideIcon, LucideProps } from "lucide-react";
import { createElement, forwardRef } from "react";

type IconFactory = typeof createLucideIcon;

const spriteIcon = (createIcon: IconFactory, key: string, href: string) => {
  const Icon = createIcon(key, []);
  const Sprite = forwardRef<SVGSVGElement, LucideProps>(({ children, ...props }, ref) => {
    // The geometry is our child. Preserve Lucide's decorative default when
    // callers did not supply their own accessible name, role or children.
    const named =
      children || Object.keys(props).some((prop) => prop.startsWith("aria-") || prop === "role" || prop === "title");
    return createElement(
      Icon,
      { ...(!named && { "aria-hidden": true }), ...props, ref },
      createElement("use", { href }),
      children,
    );
  });
  Sprite.displayName = Icon.displayName;
  return Sprite;
};

export const createIconRegistry = (
  icons: Record<string, LucideIcon>,
  createIcon: IconFactory,
  groups: readonly [string, string][],
) => {
  for (const [url, keys] of groups) {
    for (const key of keys.split(" ")) {
      // Only names generated from the installed library can reach a URL.
      const name = key.replace(/(?:^|-)([a-z0-9])/g, (_, letter: string) => letter.toUpperCase());
      let icon: ReturnType<typeof spriteIcon> | undefined;
      Object.defineProperty(icons, name, {
        enumerable: true,
        get() {
          icon ??= spriteIcon(createIcon, key, `${url}#${name}`);
          return icon;
        },
      });
    }
  }
  return icons;
};
