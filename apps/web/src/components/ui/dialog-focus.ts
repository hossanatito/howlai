/**
 * Whether something has the focus again after a dialog closed. The `FocusKeeper` sees to that at
 * once. Radix does it a moment later, and by then the person may have moved on.
 */
export function isFocusBack(): boolean {
  return document.activeElement !== document.body;
}

/** For `onCloseAutoFocus`. Radix gives the focus back unless this stops it. */
export function leaveFocusWhereItIs(event: Event): void {
  if (isFocusBack()) event.preventDefault();
}
