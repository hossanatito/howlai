import type { Modules } from "@howlsai/engine";
import { packs, presets, type Pack, type SoundCard } from "@howlsai/presets";
import { RadioGroup, Tabs } from "radix-ui";
import { useEffect, useId, useRef, useState } from "react";
import { Howl } from "@/components/howl";
import { isChanged, soundOf } from "../projects/chosen-sound";
import { KeyMenu } from "./key-menu";
import { useStudio } from "./studio-context";
import { TempoField } from "./tempo-field";

/** Radix makes ids of these, and an id has no spaces. */
const tabOf = (pack: Pack) => pack.replaceAll(" ", "-");

/** Every sound there is, in packs. Tapping a card is heard at once. */
export function SoundCards() {
  const presetId = useStudio((state) => state.project.presetId);
  const edits = useStudio((state) => state.project.edits);
  const chosen = soundOf({ presetId, edits });
  const [openPack, setOpenPack] = useState<Pack>(chosen.pack ?? packs[0]);

  return (
    <Tabs.Root
      value={tabOf(openPack)}
      onValueChange={(tab) => {
        setOpenPack(packs.find((pack) => tabOf(pack) === tab) ?? openPack);
      }}
      className="flex min-w-0 flex-col gap-3"
    >
      <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
        <Tabs.List aria-label="Packs" className="flex gap-5 text-lg font-medium">
          {packs.map((pack) => (
            <Tabs.Trigger
              key={pack}
              value={tabOf(pack)}
              className="group flex h-11 items-center gap-2"
            >
              <span className="border-b-2 border-transparent pb-1 text-muted-foreground transition-colors group-hover:text-foreground group-data-[state=active]:border-foreground group-data-[state=active]:text-foreground">
                {pack}
              </span>
              {pack === chosen.pack && pack !== openPack && (
                <span className="size-2 rounded-full bg-foreground">
                  <span className="sr-only">has the sound that is on</span>
                </span>
              )}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        <KeyMenu />
        <TempoField />
      </div>
      {packs.map((pack) => (
        // The cards can be focused, so there is no need to stop here on the way to them.
        <Tabs.Content key={pack} value={tabOf(pack)} tabIndex={-1}>
          <CardRow pack={pack} chosenId={chosen.id} edits={edits} />
        </Tabs.Content>
      ))}
    </Tabs.Root>
  );
}

interface CardRowProps {
  readonly pack: Pack;
  readonly chosenId: string;
  readonly edits: Readonly<Partial<Record<string, Modules>>>;
}

/** The cards of one pack. The row scrolls sideways where they do not all fit. */
function CardRow({ pack, chosenId, edits }: CardRowProps) {
  const isIdle = useStudio((state) => state.phase === "idle");
  const setPreset = useStudio((state) => state.setPreset);
  const rowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const row = rowRef.current;
    const card = row?.querySelector<HTMLElement>("[data-state=checked]");
    if (row && card) row.scrollLeft = card.offsetLeft - (row.clientWidth - card.offsetWidth) / 2;
  }, []);

  return (
    <RadioGroup.Root
      ref={rowRef}
      aria-label={pack}
      value={chosenId}
      onValueChange={setPreset}
      disabled={!isIdle}
      orientation="horizontal"
      className="relative -mx-5 flex snap-x scroll-px-5 gap-3 overflow-x-auto px-5 py-2 sm:-mx-10 sm:scroll-px-10 sm:px-10"
    >
      {presets
        .filter((preset) => preset.pack === null || preset.pack === pack)
        .map((preset) => (
          <Card
            key={preset.id}
            preset={preset}
            modules={edits[preset.id] ?? preset.modules}
            isOn={preset.id === chosenId}
            isChanged={isChanged({ edits }, preset.id)}
          />
        ))}
    </RadioGroup.Root>
  );
}

interface CardProps {
  readonly preset: SoundCard;
  readonly modules: Modules;
  readonly isOn: boolean;
  readonly isChanged: boolean;
}

function Card({ preset, modules, isOn, isChanged }: CardProps) {
  const nameId = useId();
  const hintId = useId();
  return (
    <RadioGroup.Item
      value={preset.id}
      aria-labelledby={nameId}
      aria-describedby={hintId}
      className="flex w-40 shrink-0 snap-start flex-col rounded-md border p-3 text-left transition-colors hover:bg-surface disabled:pointer-events-none disabled:opacity-45 data-[state=checked]:border-foreground data-[state=checked]:bg-surface sm:w-46"
    >
      <Howl modules={modules} isOn={isOn} className="h-14 w-full" />
      <span id={nameId} className="mt-2 font-display text-[1.05rem] leading-tight font-semibold">
        {preset.name}
      </span>
      <span id={hintId} className="text-sm text-muted-foreground">
        {isChanged ? "Changed" : preset.hint}
      </span>
    </RadioGroup.Item>
  );
}
