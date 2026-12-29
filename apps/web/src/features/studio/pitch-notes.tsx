import { KEY_LABELS, worstNotes, type SongKey, type SungNote } from "@howlsai/engine";
import { Play, Square, X } from "lucide-react";
import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import { lastCount, vocalStart } from "../projects/project";
import { pitchReference } from "../projects/song-facts";
import { formatTime } from "./format";
import { KeyPicker } from "./key-picker";
import { countText, missText } from "./miss-text";
import { RecordButton } from "./record-button";
import { useStudio } from "./studio-context";

/** More than this is no place to start. */
const MAX_SPOTS = 5;

/** Which notes were off, and where to begin with them. */
export function PitchNotes() {
  const { key, isOwn } = pitchReference(useStudio((state) => state.project));
  const closePitch = useStudio((state) => state.closePitch);
  const titleRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    // The picture is above the title, and should stay in sight.
    titleRef.current?.focus({ preventScroll: true });
  }, []);

  return (
    <section aria-labelledby="pitch-title" className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-3">
        <h2
          ref={titleRef}
          id="pitch-title"
          tabIndex={-1}
          className="font-display text-2xl font-semibold"
        >
          Your pitch
        </h2>
        <Button variant="ghost" size="icon" aria-label="Close your pitch" onClick={closePitch}>
          <X />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <KeyPicker value={key} describedBy="pitch-reference" />
        <div id="pitch-reference" className="text-muted-foreground">
          <p>{comparisonText(key)}</p>
          {isOwn && <p>Your own pitch counts here, not a piano&rsquo;s.</p>}
        </div>
      </div>
      <Verdict onRetry={() => titleRef.current?.focus()} />
      <div>
        <RecordButton label="Record again" />
      </div>
    </section>
  );
}

function comparisonText(key: SongKey | null): string {
  return key
    ? `Compared with the notes of ${KEY_LABELS[key.root]} ${key.scale}`
    : "Compared with the nearest notes";
}

function Verdict({ onRetry }: { onRetry: () => void }) {
  const singing = useStudio((state) => state.singing);
  const last = useStudio((state) => lastCount(state.project, pitchReference(state.project).key));
  const voice = useStudio((state) => state.voice);
  const hasNoSinging = useStudio((state) => state.hasNoSinging);
  const studyVoice = useStudio((state) => state.studyVoice);
  const openPitch = useStudio((state) => state.openPitch);
  const closePitch = useStudio((state) => state.closePitch);
  const hasFailed = hasNoSinging || voice === "failed";
  const missed = singing?.notes.filter(({ miss }) => miss) ?? [];

  function statusText(): string {
    if (hasFailed) return "We couldn’t work out your notes.";
    if (voice === "studying") return "Getting to know your voice";
    if (!singing) return "Listening to your song";
    if (!singing.hasHeldNotes) return "There are no held notes in this take.";
    return countText(missed.length, last);
  }

  return (
    <div className="flex flex-col gap-4">
      {/* Always there, because screen readers only announce changes inside it. */}
      <p role="status" className="text-xl font-medium text-balance">
        {statusText()}
      </p>
      {hasFailed && (
        <div>
          <Button
            variant="outline"
            onClick={() => {
              // The button goes away, and the focus must not go with it.
              onRetry();
              if (voice === "failed") {
                void studyVoice();
                return;
              }
              closePitch();
              openPitch();
            }}
          >
            Try again
          </Button>
        </div>
      )}
      {!hasFailed && singing?.hasHeldNotes && missed.length > 0 && (
        <Spots notes={worstNotes(missed, MAX_SPOTS)} />
      )}
    </div>
  );
}

function Spots({ notes }: { notes: readonly SungNote[] }) {
  const start = useStudio((state) => vocalStart(state.project));
  const isIdle = useStudio((state) => state.phase === "idle");
  const playingSpot = useStudio((state) => state.playingSpot);
  const playSpot = useStudio((state) => state.playSpot);

  return (
    <div className="flex flex-col gap-3">
      <p id="spots-title">Start here:</p>
      <ul aria-labelledby="spots-title" className="flex flex-wrap gap-3">
        {notes.map((note) => {
          if (!note.miss) return null;
          const isPlaying = note === playingSpot;
          const time = formatTime(Math.max(0, start + note.miss.startFrame));
          const text = missText(note.miss);
          return (
            <li key={note.startFrame} className="max-sm:w-full">
              <Button
                variant="outline"
                className="max-sm:w-full max-sm:justify-start"
                aria-label={`${isPlaying ? "Stop" : "Play"} ${time}, ${text.toLowerCase()}`}
                disabled={!isIdle}
                onClick={() => {
                  playSpot(note);
                }}
              >
                {isPlaying ? <Square /> : <Play />}
                <span className="tabular-nums">{time}</span>
                {text}
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
