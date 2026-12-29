import { Slider } from "./ui/slider";

interface LabeledSliderProps {
  readonly label: string;
  readonly value: number;
  /** The value as people read it, with its unit. */
  readonly valueText: string;
  readonly min: number;
  readonly max: number;
  readonly isFilled?: boolean;
  readonly step: number;
  readonly disabled?: boolean;
  readonly onValueChange: (value: number) => void;
}

export function LabeledSlider({ label, valueText, ...range }: LabeledSliderProps) {
  return (
    <div className={range.disabled ? "mt-3 opacity-45" : "mt-3"}>
      <p className="mb-1 flex justify-between tabular-nums" aria-hidden>
        <span>{label}</span>
        <span className="text-muted-foreground">{valueText}</span>
      </p>
      <Slider {...range} aria-label={label} valueText={valueText} />
    </div>
  );
}
