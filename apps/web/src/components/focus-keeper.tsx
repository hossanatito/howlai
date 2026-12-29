"use client";

import { useEffect } from "react";

/**
 * When the control that has the focus goes away, the closest thing around it takes the focus, so that
 * keyboards and screen readers carry on from the same place instead of the top of the page.
 */
export function FocusKeeper() {
  useEffect(() => {
    /** Where the focus is, from the inside out, and then where it was before a dialog took it. */
    let places: readonly HTMLElement[] = [];

    const remember = ({ target }: FocusEvent) => {
      const before = places.filter((place) => place.isConnected);
      places = [...new Set([...placesAround(target as HTMLElement), ...before])];
    };
    const forget = () => {
      places = [];
    };
    const keep = () => {
      const isGone = places.length > 0 && !places[0].isConnected;
      if (isGone && document.activeElement === document.body)
        places.some((place) => place.isConnected && takesFocus(place));
    };

    const observer = new MutationObserver(keep);
    observer.observe(document.body, { childList: true, subtree: true });
    document.addEventListener("focusin", remember);
    // Whoever taps next to a control has left it on purpose.
    document.addEventListener("pointerdown", forget);
    return () => {
      observer.disconnect();
      document.removeEventListener("focusin", remember);
      document.removeEventListener("pointerdown", forget);
    };
  }, []);

  return null;
}

/** An element and everything it is in, up to the page itself. */
function placesAround(element: HTMLElement): HTMLElement[] {
  const parent = element.parentElement;
  return [element, ...(parent && parent !== document.body ? placesAround(parent) : [])];
}

/** Focuses a control, or anything else on the page. Returns false if it cannot, for example because it is hidden. */
function takesFocus(place: HTMLElement): boolean {
  const isFocused = () => document.activeElement === place;
  place.focus({ preventScroll: true });
  if (isFocused() || place.hasAttribute("tabindex")) return isFocused();
  // It is not a control. This lets it have the focus without making it a stop for the Tab key.
  place.tabIndex = -1;
  place.style.outline = "none";
  place.focus({ preventScroll: true });
  return isFocused();
}
