import { cn } from "cn";
import { useEffect, useId, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";
import { ConfirmDialog, type Question } from "@/components/confirm-dialog";
import { LabeledSlider } from "@/components/labeled-slider";
import { Button } from "@/components/ui/button";
import { soundOf } from "../projects/chosen-sound";
import type { ToneMatch } from "../projects/project";
import { takesToneMatch } from "../projects/song-tone";
import { EffectRow } from "./effect-row";
import { FileButton } from "./file-button";
import { matchNews } from "./match-news";
import { PanelSection } from "./panel-section";
import { useStudio } from "./studio-context";
import { TaskProgress } from "./task-progress";

/** Gives the voice the tone of another recording. */
export function ToneMatchSection() {
  const isLearning = useStudio((state) => state.phase === "matching");
  const isAsking = useStudio((state) => state.wholeSong !== null);
  const canMatch = useStudio((state) => takesToneMatch(soundOf(state.project)));
  const toneMatch = useStudio((state) => state.project.toneMatch);
  const removeToneMatch = useStudio((state) => state.removeToneMatch);
  const sectionRef = useRef<HTMLElement>(null);
  const chooseRef = useRef<HTMLButtonElement>(null);
  const rowId = useId();

  const goOn = () => {
    (document.getElementById(rowId) ?? chooseRef.current)?.focus();
  };
  useGoOnAfter(isLearning || isAsking, sectionRef, goOn);

  return (
    <PanelSection ref={sectionRef} title="Match a voice">
      {isLearning ? (
        <TaskProgress />
      ) : !canMatch ? (
        <p>Tone match works with Clean vocal and Tuned sounds.</p>
      ) : toneMatch ? (
        <MatchRow
          id={rowId}
          toneMatch={toneMatch}
          onRemove={() => {
            flushSync(removeToneMatch);
            goOn();
          }}
        />
      ) : (
        <ChooseRecording ref={chooseRef} />
      )}
      {canMatch && <News />}
      <WholeSongQuestion />
    </PanelSection>
  );
}

/** Moves the focus on once `isBusy` is over, unless somebody went elsewhere meanwhile. */
function useGoOnAfter(isBusy: boolean, area: RefObject<HTMLElement | null>, goOn: () => void) {
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !isBusy) {
      const { activeElement, body } = document;
      const isHere =
        activeElement === body ||
        area.current?.contains(activeElement) === true ||
        activeElement?.closest("[role=alertdialog]") != null;
      if (isHere) goOn();
    }
    wasBusy.current = isBusy;
  });
}

function ChooseRecording({ ref }: { ref: RefObject<HTMLButtonElement | null> }) {
  const isReady = useStudio((state) => state.phase === "idle");
  const matchVoice = useStudio((state) => state.matchVoice);
  return (
    <>
      <p className="mb-4">
        Give your voice the tone of another recording. Use one voice on its own, without a beat.
      </p>
      <FileButton
        ref={ref}
        label="Choose a recording"
        disabled={!isReady}
        onPick={(file) => void matchVoice(file)}
      />
    </>
  );
}

interface MatchRowProps {
  readonly id: string;
  readonly toneMatch: ToneMatch;
  readonly onRemove: () => void;
}

function MatchRow({ id, toneMatch, onRemove }: MatchRowProps) {
  const isReady = useStudio((state) => state.phase === "idle");
  const matchVoice = useStudio((state) => state.matchVoice);
  const setToneMatch = useStudio((state) => state.setToneMatch);
  const [isOpen, setIsOpen] = useState(true);
  const percent = Math.round(toneMatch.amount * 100);

  return (
    <div className="border-y">
      <EffectRow
        id={id}
        name="Tone match"
        isOn={toneMatch.isOn}
        isOpen={isOpen}
        disabled={!isReady}
        onSwitch={(isOn) => {
          setToneMatch({ isOn });
        }}
        onOpenChange={setIsOpen}
      >
        <p className="truncate text-muted-foreground" title={toneMatch.name}>
          {toneMatch.name}
        </p>
        <LabeledSlider
          label="Amount"
          value={percent}
          valueText={`${percent}%`}
          min={0}
          max={100}
          step={1}
          isFilled
          disabled={!isReady}
          onValueChange={(value) => {
            setToneMatch({ amount: value / 100 });
          }}
        />
        <div className="mt-6 flex justify-between gap-2">
          <FileButton
            label="Change"
            size="sm"
            disabled={!isReady}
            onPick={(file) => void matchVoice(file)}
          />
          <Button variant="ghost" size="sm" disabled={!isReady} onClick={onRemove}>
            Remove
          </Button>
        </div>
      </EffectRow>
    </div>
  );
}

/** Always there, because screen readers only announce changes inside it. */
function News() {
  const text = useStudio((state) => matchNews(state)?.text);
  const isProblem = useStudio((state) => matchNews(state)?.isProblem === true);
  return (
    <p role="status" className={cn("mt-3", isProblem ? "text-warning" : "text-muted-foreground")}>
      {text}
    </p>
  );
}

function WholeSongQuestion() {
  const isAsking = useStudio((state) => state.wholeSong !== null);
  const answer = useStudio((state) => state.answerWholeSong);
  const question: Question = {
    title: "This sounds like a whole song",
    body: "Tone match needs a voice on its own.",
    confirm: "Use it anyway",
    onConfirm: () => {
      answer(true);
    },
  };
  return (
    <ConfirmDialog
      question={isAsking ? question : null}
      onClose={() => {
        answer(false);
      }}
    />
  );
}
