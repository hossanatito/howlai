import {
  effects,
  withEffect,
  withEffectMoved,
  withoutEffect,
  withParam,
  withSwitch,
  type ModuleDefinition,
  type Modules,
} from "@howlsai/engine";
import { ChevronDown, Plus } from "lucide-react";
import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";
import { flushSync } from "react-dom";
import { ConfirmDialog, type Question } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { PanelContent } from "@/components/ui/panel";
import { Switch } from "@/components/ui/switch";
import { cn } from "cn";
import { isChanged, soundOf } from "../projects/chosen-sound";
import { songTempo } from "../projects/song-facts";
import { CompareButton } from "./compare-button";
import { EffectControls } from "./effect-controls";
import { PlayButton } from "./play-button";
import { useStudio } from "./studio-context";

/** Every effect of the chosen sound. What is changed here stays with the project. */
export function AdjustPanel() {
  const project = useStudio((state) => state.project);
  const { name, modules } = soundOf(project);

  return (
    <PanelContent
      title={name}
      actions={<ResetButton name={name} isChanged={isChanged(project, project.presetId)} />}
      toolbar={
        <div className="flex gap-3 border-b px-5 py-2 lg:hidden">
          <PlayButton size="icon" />
          <CompareButton label="Hold for original" />
        </div>
      }
    >
      <Effects modules={modules} />
    </PanelContent>
  );
}

function ResetButton({ name, isChanged }: { name: string; isChanged: boolean }) {
  const isReady = useStudio((state) => state.phase === "idle");
  const resetSound = useStudio((state) => state.resetSound);
  const [question, setQuestion] = useState<Question | null>(null);

  return (
    <>
      {isChanged && (
        <Button
          variant="ghost"
          size="sm"
          disabled={!isReady}
          onClick={() => {
            setQuestion({
              title: `Put ${name} back to how it was?`,
              body: "The changes you made to it will be gone.",
              confirm: "Reset",
              onConfirm: resetSound,
            });
          }}
        >
          Reset
        </Button>
      )}
      <ConfirmDialog
        question={question}
        onClose={() => {
          setQuestion(null);
        }}
      />
    </>
  );
}

const voiceEffects = [...effects.values()].filter(({ stage }) => stage === "voice");
const soundEffects = [...effects.values()].filter(({ stage }) => stage === "sound");

/** The effects from first to last. One at a time shows its controls. */
function Effects({ modules }: { modules: Modules }) {
  const editSound = useStudio((state) => state.editSound);
  const [openType, setOpenType] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const addButton = useRef<HTMLButtonElement>(null);
  const id = useId();
  const idOf = (type: string) => `${id}-${type}`;

  const chain = modules.flatMap(({ type }) => soundEffects.find((one) => one.type === type) ?? []);
  const missing = soundEffects.filter((definition) => !chain.includes(definition));

  /** Changes the list, and then goes on at one of its effects, or at the button that adds one. */
  function changeList(change: (modules: Modules) => Modules, goTo?: string, says = "") {
    flushSync(() => {
      editSound(change);
      setAnnouncement(says);
    });
    const target = goTo === undefined ? addButton.current : document.getElementById(idOf(goTo));
    target?.focus();
  }

  const add = ({ type }: ModuleDefinition) => {
    setOpenType(type);
    changeList((current) => withEffect(current, type), type);
  };

  const remove = ({ type, name }: ModuleDefinition, index: number) => {
    const next = index + 1 in chain ? chain[index + 1].type : undefined;
    changeList((current) => withoutEffect(current, type), next, `${name} removed`);
  };

  const move = ({ type, name }: ModuleDefinition, index: number, by: -1 | 1) => {
    if (!(index + by in chain)) return;
    flushSync(() => {
      editSound((current) => withEffectMoved(current, type, by));
      setAnnouncement(`${name} is now ${index + by + 1} of ${chain.length}`);
    });
    document.getElementById(idOf(type))?.closest("li")?.scrollIntoView({ block: "nearest" });
  };

  const rowOf = (definition: ModuleDefinition, actions?: ReactNode) => (
    <EffectRow
      key={definition.type}
      id={idOf(definition.type)}
      definition={definition}
      modules={modules}
      isOpen={definition.type === openType}
      onOpenChange={(isOpen) => {
        setOpenType(isOpen ? definition.type : null);
      }}
      actions={actions}
    />
  );

  return (
    <>
      <EffectList title="Your voice">{voiceEffects.map((one) => rowOf(one))}</EffectList>
      <EffectList title="Sound, from first to last">
        {chain.map((definition, index) =>
          rowOf(
            definition,
            <ListActions
              isFirst={index === 0}
              isLast={index === chain.length - 1}
              onMove={(by) => {
                move(definition, index, by);
              }}
              onRemove={() => {
                remove(definition, index);
              }}
            />,
          ),
        )}
      </EffectList>
      {missing.length > 0 && <AddEffect ref={addButton} choices={missing} onAdd={add} />}
      <p role="status" className="sr-only">
        {announcement}
      </p>
    </>
  );
}

function EffectList({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="not-first:mt-8">
      <h3 className="mb-2 text-muted-foreground">{title}</h3>
      <ol className="divide-y border-y">{children}</ol>
    </section>
  );
}

interface EffectRowProps {
  /** Goes to the button that unfolds the controls. */
  readonly id: string;
  readonly definition: ModuleDefinition;
  readonly modules: Modules;
  readonly isOpen: boolean;
  readonly onOpenChange: (isOpen: boolean) => void;
  readonly actions?: ReactNode;
}

function EffectRow({ id, definition, modules, isOpen, onOpenChange, actions }: EffectRowProps) {
  const isReady = useStudio((state) => state.phase === "idle");
  const editSound = useStudio((state) => state.editSound);
  const tempo = useStudio((state) => songTempo(state.project));
  const { type, name } = definition;
  const setting = modules.find((one) => one.type === type);
  const isOn = setting !== undefined && !setting.bypass;
  const rowRef = useScrollIntoView<HTMLLIElement>(isOpen);

  return (
    <li ref={rowRef}>
      <div className="flex items-center gap-3">
        <Switch
          aria-label={name}
          checked={isOn}
          disabled={!isReady}
          onCheckedChange={(checked) => {
            editSound((current) => withSwitch(current, type, checked));
          }}
        />
        <h4 className="flex-1">
          <button
            id={id}
            type="button"
            aria-expanded={isOpen}
            className={cn(
              "flex h-14 w-full items-center justify-between font-medium -outline-offset-2 transition-colors hover:text-foreground",
              !isOn && "text-muted-foreground",
            )}
            onClick={() => {
              onOpenChange(!isOpen);
            }}
          >
            {name}
            <ChevronDown
              aria-hidden
              className={cn("size-5 text-muted-foreground transition-transform", {
                "rotate-180": isOpen,
              })}
            />
          </button>
        </h4>
      </div>
      {isOpen && (
        <div role="group" aria-labelledby={id} className="pb-5 pl-15">
          <EffectControls
            definition={definition}
            params={setting?.params ?? {}}
            tempo={tempo}
            disabled={!isReady}
            onChange={(param, value) => {
              editSound((current) => withParam(current, type, param, value));
            }}
          />
          {actions}
        </div>
      )}
    </li>
  );
}

interface ListActionsProps {
  readonly isFirst: boolean;
  readonly isLast: boolean;
  readonly onMove: (by: -1 | 1) => void;
  readonly onRemove: () => void;
}

/** What can be done to an effect in the list. */
function ListActions({ isFirst, isLast, onMove, onRemove }: ListActionsProps) {
  const isReady = useStudio((state) => state.phase === "idle");
  const common = { variant: "outline", size: "sm", disabled: !isReady } as const;
  return (
    <div className="mt-6 flex gap-2">
      {/* A button that is switched off would lose the focus, just when it has done its last move. */}
      <Button
        {...common}
        aria-disabled={isFirst}
        className="aria-disabled:opacity-45"
        onClick={() => {
          onMove(-1);
        }}
      >
        Earlier
      </Button>
      <Button
        {...common}
        aria-disabled={isLast}
        className="aria-disabled:opacity-45"
        onClick={() => {
          onMove(1);
        }}
      >
        Later
      </Button>
      <Button {...common} variant="ghost" className="ml-auto" onClick={onRemove}>
        Remove
      </Button>
    </div>
  );
}

interface AddEffectProps {
  readonly ref: Ref<HTMLButtonElement>;
  readonly choices: readonly ModuleDefinition[];
  readonly onAdd: (definition: ModuleDefinition) => void;
}

function AddEffect({ ref, choices, onAdd }: AddEffectProps) {
  const isReady = useStudio((state) => state.phase === "idle");
  const [isOpen, setIsOpen] = useState(false);
  const areaRef = useScrollIntoView<HTMLDivElement>(isOpen);
  return (
    <div ref={areaRef} className="mt-5">
      <Button
        ref={ref}
        variant="outline"
        aria-expanded={isOpen}
        disabled={!isReady}
        onClick={() => {
          setIsOpen(!isOpen);
        }}
      >
        <Plus />
        Add an effect
      </Button>
      {isOpen && (
        <ul aria-label="Effects to add" className="mt-4 flex flex-wrap gap-3">
          {choices.map((definition) => (
            <li key={definition.type}>
              <Button
                variant="outline"
                disabled={!isReady}
                onClick={() => {
                  setIsOpen(false);
                  onAdd(definition);
                }}
              >
                {definition.name}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Brings an element into view as it opens, with everything that unfolds in it. */
function useScrollIntoView<T extends HTMLElement>(isOpen: boolean) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (isOpen) ref.current?.scrollIntoView({ block: "nearest" });
  }, [isOpen]);
  return ref;
}
