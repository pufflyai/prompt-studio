import { ChakraProvider, psTheme } from "@pstdio/ui";
import { useState } from "react";
import { initial, type Shape } from "./model";
import { Surface } from "./surface";

export default { title: "Board/Shared shape editor", fullscreen: true };
export const SharedBoard = () => {
  const [items, set] = useState<Shape[]>([initial]);
  return (
    <ChakraProvider value={psTheme}>
      <Surface
        active
        items={items}
        status=""
        change={({ id, shape }) => set((current) => [...current.filter((s) => s.id !== id), ...(shape ? [shape] : [])])}
      />
    </ChakraProvider>
  );
};
