import { useState } from "react";
import { greatWaveLayers, type Layer } from "./marmalade-layers";

interface Document {
  title: string;
  layers: readonly Layer[];
}

export const sample: Document = { title: "Great Wave", layers: greatWaveLayers };

export const useMarmaladeDocument = () => {
  const [history, setHistory] = useState<{ current: Document; past: Document[]; future: Document[] }>({
    current: sample,
    past: [],
    future: [],
  });
  const commit = (change: (current: Document) => Document) => {
    setHistory((state) => {
      const current = change(state.current);
      if (current === state.current) return state;
      return { current, past: [...state.past, state.current].slice(-30), future: [] };
    });
  };
  const undo = () =>
    setHistory((state) => {
      const current = state.past.at(-1);
      return current ? { current, past: state.past.slice(0, -1), future: [state.current, ...state.future] } : state;
    });
  const redo = () =>
    setHistory((state) => {
      const [current, ...future] = state.future;
      return current ? { current, past: [...state.past, state.current], future } : state;
    });
  return {
    document: history.current,
    canUndo: Boolean(history.past.length),
    canRedo: Boolean(history.future.length),
    commit,
    undo,
    redo,
  };
};
