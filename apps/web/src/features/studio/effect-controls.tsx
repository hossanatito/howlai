import {
  isIdle,
  resolveParams,
  type ModuleDefinition,
  type ParamSpec,
  type ParamValue,
  type ParamValues,
} from "@howlsai/engine";
import { useId, type ReactNode } from "react";
import { LabeledSlider } from "@/components/labeled-slider";
import { Select } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { sliderRange, toPosition, toText, toValue } from "@/lib/control-scale";

interface EffectControlsProps {
  readonly definition: ModuleDefinition;
  readonly params: Readonly<Record<string, unknown>>;
  readonly disabled: boolean;
  readonly onChange: (name: string, value: ParamValue) => void;
}

/** Everything that can be set about an effect, in groups. */
export function EffectControls({ definition, params, disabled, onChange }: EffectControlsProps) {
  const values = resolveParams(definition.params, params);
  return groupsOf(definition).map(({ title, controls }) => (
    <Group key={title} title={title}>
      {controls.map(([name, spec]) => (
        <Control
          key={name}
          spec={spec}
          value={values[name]}
          disabled={disabled || isIdle(spec, values)}
          onChange={(value) => {
            onChange(name, value);
          }}
        />
      ))}
    </Group>
  ));
}

/** The controls in their groups. What the song decides is not among them. */
function groupsOf({ params }: ModuleDefinition) {
  const groups = new Map<string, [name: string, spec: ParamSpec][]>();
  for (const [name, spec] of Object.entries(params)) {
    if (spec.kind === "choice" && spec.isFromSong) continue;
    const title = spec.group ?? "";
    groups.set(title, [...(groups.get(title) ?? []), [name, spec]]);
  }
  return [...groups].map(([title, controls]) => ({ title, controls }));
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const titleId = useId();
  if (!title) return children;
  return (
    <div role="group" aria-labelledby={titleId} className="not-first:mt-6">
      <h5 id={titleId} className="font-medium text-muted-foreground">
        {title}
      </h5>
      {children}
    </div>
  );
}

interface ControlProps {
  readonly spec: ParamSpec;
  readonly value: ParamValues[string];
  readonly disabled: boolean;
  readonly onChange: (value: ParamValue) => void;
}

function Control({ spec, value, disabled, onChange }: ControlProps) {
  if (spec.kind === "number") {
    const isMiddleNothing = spec.min < 0 && spec.max > 0;
    return (
      <LabeledSlider
        label={spec.label}
        value={toPosition(spec, Number(value))}
        valueText={toText(spec, value)}
        {...sliderRange(spec)}
        isFilled={!isMiddleNothing}
        disabled={disabled}
        onValueChange={(position) => {
          onChange(toValue(spec, position));
        }}
      />
    );
  }
  if (spec.kind === "switch") {
    return (
      <label className="mt-3 flex h-11 items-center justify-between">
        {spec.label}
        <Switch checked={value === true} disabled={disabled} onCheckedChange={onChange} />
      </label>
    );
  }
  return (
    <label className="mt-3 flex items-center justify-between gap-3">
      <span className={disabled ? "opacity-45" : undefined}>{spec.label}</span>
      <Select
        value={String(value)}
        disabled={disabled}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      >
        {spec.options.map((option) => (
          <option key={option} value={option}>
            {toText(spec, option)}
          </option>
        ))}
      </Select>
    </label>
  );
}
