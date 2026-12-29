"use client";

import { Slider as SliderPrimitive } from "radix-ui";

interface SliderProps {
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly disabled?: boolean;
  /** Whether to colour the track up to the handle. Leave it out where the middle means "none". */
  readonly isFilled?: boolean;
  readonly "aria-label": string;
  /** The value as people read it, with its unit. */
  readonly valueText: string;
  readonly onValueChange: (value: number) => void;
}

/**
 * A slider with one handle. A finger has to take hold of the handle. Anywhere else it scrolls the
 * page, as it would be too easy to change something by accident.
 */
export function Slider({
  value,
  valueText,
  isFilled = false,
  onValueChange,
  ...props
}: SliderProps) {
  const { "aria-label": label, ...range } = props;
  return (
    <SliderPrimitive.Root
      {...range}
      value={[value]}
      onValueChange={([next]) => {
        onValueChange(next);
      }}
      onPointerDown={(event) => {
        const target = event.target as Element;
        if (event.pointerType !== "touch" || target.getAttribute("role") === "slider") return;
        event.preventDefault();
        // The browser gives every touch to the element it started on, and the slider follows those.
        target.releasePointerCapture(event.pointerId);
      }}
      // The library blocks scrolling on all of it. Here only the handle does.
      style={{ touchAction: "pan-y" }}
      className="relative flex h-11 w-full items-center select-none"
    >
      <SliderPrimitive.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-border">
        {isFilled && <SliderPrimitive.Range className="absolute h-full bg-beat" />}
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        aria-label={label}
        aria-valuetext={valueText}
        className="block size-6 touch-none rounded-full border-4 border-background bg-foreground after:absolute after:-inset-2.5"
      />
    </SliderPrimitive.Root>
  );
}
