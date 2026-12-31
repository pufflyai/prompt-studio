import { ChakraProvider, psTheme } from "@pstdio/ui";
import { useState } from "react";
import { applyChange, initial, type Shape } from "./model";
import { Surface } from "./surface";

export default { title: "Extensions/Board/Shared shape editor", fullscreen: true };
export const SharedBoard = () => {
  const [items, set] = useState<Shape[]>([initial]);
  return (
    <ChakraProvider value={psTheme}>
      <Surface
        active
        items={items}
        status=""
        change={(edit) =>
          set((current) => {
            const shapes = new Map(current.map((item) => [item.id, item]));
            applyChange(shapes, edit);
            return [...shapes.values()];
          })
        }
      />
    </ChakraProvider>
  );
};
