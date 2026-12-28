import { presets } from "@howlsai/presets";
import { RadioGroup } from "radix-ui";
import { useStudio } from "./studio-context";

/** Every sound there is. Picking one is heard at once. */
export function PresetPicker({ labelId }: { readonly labelId: string }) {
  const presetId = useStudio((state) => state.project.presetId);
  const isIdle = useStudio((state) => state.phase === "idle");
  const setPreset = useStudio((state) => state.setPreset);

  return (
    <RadioGroup.Root
      aria-labelledby={labelId}
      value={presetId}
      onValueChange={setPreset}
      disabled={!isIdle}
      className="flex flex-wrap gap-2"
    >
      {presets.map(({ id, name }) => (
        <RadioGroup.Item
          key={id}
          value={id}
          className="h-11 rounded-full border px-3.5 font-medium transition-colors hover:bg-surface disabled:pointer-events-none disabled:opacity-45 data-[state=checked]:border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground sm:px-5"
        >
          {name}
        </RadioGroup.Item>
      ))}
    </RadioGroup.Root>
  );
}
