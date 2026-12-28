"use client";

import { Slider as SliderPrimitive } from "radix-ui";

interface SliderProps {
  readonly value: number;
  readonly min: number;
  readonly max: number;
  readonly step: number;
  /** Whether to colour the track up to the handle. Leave it out where the middle means "none". */
  readonly isFilled?: boolean;
  readonly "aria-label": string;
  /** The value as people read it, with its unit. */
  readonly valueText: string;
  readonly onValueChange: (value: number) => void;
}

/** A slider with one handle. */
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
      className="relative flex h-11 w-full touch-none items-center select-none"
    >
      <SliderPrimitive.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-border">
        {isFilled && <SliderPrimitive.Range className="absolute h-full bg-beat" />}
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        aria-label={label}
        aria-valuetext={valueText}
        className="block size-6 rounded-full border-4 border-background bg-foreground"
      />
    </SliderPrimitive.Root>
  );
}
