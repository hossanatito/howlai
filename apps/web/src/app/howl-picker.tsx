"use client";

import { cn } from "cn";
import { RadioGroup } from "radix-ui";
import { useState } from "react";
import { HOWL_BOX } from "./howl-box";

interface HowlPickerProps {
  readonly sounds: readonly Sound[];
}

interface Sound {
  readonly id: string;
  readonly name: string;
  /** One for every voice, the singer first. */
  readonly paths: readonly string[];
}

/** A howl that takes the shape of the sound that is tapped, without a sound. */
export function HowlPicker({ sounds }: HowlPickerProps) {
  const [chosen, setChosen] = useState(sounds[0]);
  const mostVoices = Math.max(...sounds.map(({ paths }) => paths.length));

  return (
    <div className="flex flex-col gap-10">
      <svg
        viewBox={`0 0 ${HOWL_BOX.width} ${HOWL_BOX.height}`}
        preserveAspectRatio="none"
        className="howl h-36 w-full overflow-visible neon sm:h-56"
        data-testid="howl"
        aria-hidden
      >
        {Array.from({ length: mostVoices }, (_, voice) => (
          // Voices that this sound does not have wait behind the singer, and come out from there.
          <path
            key={voice}
            d={chosen.paths[voice] ?? chosen.paths[0]}
            className={cn(
              "fill-voice/20 stroke-voice stroke-2",
              voice >= chosen.paths.length && "opacity-0",
            )}
            vectorEffect="non-scaling-stroke"
          />
        ))}
      </svg>
      <RadioGroup.Root
        aria-label="See what a sound does"
        orientation="horizontal"
        value={chosen.id}
        onValueChange={(id) => {
          setChosen(sounds.find((sound) => sound.id === id) ?? sounds[0]);
        }}
        className="-my-2 flex scroll-px-5 gap-2 overflow-x-auto px-5 py-2 sm:flex-wrap sm:px-10"
      >
        {sounds.map(({ id, name }) => (
          <RadioGroup.Item
            key={id}
            value={id}
            className="h-11 shrink-0 rounded-full border px-5 font-medium transition-colors hover:bg-surface data-[state=checked]:border-foreground data-[state=checked]:bg-foreground data-[state=checked]:text-background"
          >
            {name}
          </RadioGroup.Item>
        ))}
      </RadioGroup.Root>
    </div>
  );
}
