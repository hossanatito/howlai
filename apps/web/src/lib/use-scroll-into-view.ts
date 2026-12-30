import { useEffect, useRef } from "react";

/** Brings an element into view as it opens, with everything that unfolds in it. */
export function useScrollIntoView<T extends HTMLElement>(isOpen: boolean) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (isOpen) ref.current?.scrollIntoView({ block: "nearest" });
  }, [isOpen]);
  return ref;
}
