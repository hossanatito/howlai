import type { PitchReference, Singing } from "@howlsai/engine";
import type { AssetRef, EngineClient, EngineErrorCode } from "@howlsai/engine/web";
import { isSameKey } from "../projects/same-key";

/** A vocal, and what it is compared with. */
export interface SingingQuestion {
  readonly vocal: AssetRef;
  readonly beatId: string | null;
  readonly reference: PitchReference;
}

export interface SingingWatcherDeps {
  readonly engine: Pick<EngineClient, "studySinging">;
  /** Null while nobody looks. */
  readonly getQuestion: () => SingingQuestion | null;
  /** Whether nothing is on its way that would change the question. */
  readonly isSettled: () => boolean;
  /** Called with null once an answer is out of date. */
  readonly show: (singing: Singing | null) => void;
  readonly answer: (question: SingingQuestion, singing: Singing) => void;
  readonly fail: () => void;
  readonly log: (reason: unknown) => EngineErrorCode;
}

/**
 * Works out the notes of a vocal while somebody looks at them. The function it returns has to be
 * called whenever something may have changed.
 */
export function createSingingWatcher(deps: SingingWatcherDeps): () => void {
  const { engine, getQuestion, isSettled, show, answer, fail, log } = deps;
  let question: SingingQuestion | null = null;
  /** Belongs to the question once it has been asked. */
  let asked: AbortController | null = null;

  async function ask(current: SingingQuestion, mine: AbortController): Promise<void> {
    try {
      const { vocal, reference } = current;
      const singing = await engine.studySinging(vocal, reference, { signal: mine.signal });
      if (asked === mine) answer(current, singing);
    } catch (reason) {
      if (asked !== mine) return;
      // Something else needed the voice. The next change asks again.
      if (log(reason) === "cancelled") asked = null;
      else fail();
    }
  }

  return () => {
    const next = getQuestion();
    if (!isSameQuestion(next, question)) {
      asked?.abort();
      asked = null;
      question = next;
      show(null);
    }
    if (question && !asked && isSettled()) {
      asked = new AbortController();
      void ask(question, asked);
    }
  };
}

function isSameQuestion(a: SingingQuestion | null, b: SingingQuestion | null): boolean {
  if (!a || !b) return a === b;
  const [one, other] = [a.reference, b.reference];
  return (
    a.vocal.id === b.vocal.id &&
    a.beatId === b.beatId &&
    one.cents === other.cents &&
    one.isOwn === other.isOwn &&
    isSameKey(one.key, other.key)
  );
}
