"use client";

import { cn } from "cn";
import Link from "next/link";
import { useEffect, useEffectEvent, useState } from "react";
import { useStore } from "zustand";
import { MessageBar } from "@/components/message-bar";
import { Notice } from "@/components/notice";
import { Panel, panelRoomStyles } from "@/components/ui/panel";
import { soundOf } from "../projects/chosen-sound";
import { AdjustPanel } from "./adjust-panel";
import { createBrowserDeps } from "./browser-deps";
import { ChooseTakeDialog } from "./choose-take-dialog";
import { MixControls } from "./mix-controls";
import { PitchNotes } from "./pitch-notes";
import { PitchStage } from "./pitch-stage";
import { RecordingStage } from "./recording-stage";
import { SoundControls } from "./sound-controls";
import { StudioContext, useStudio } from "./studio-context";
import { StudioHeader } from "./studio-header";
import { createStudioStore, type StudioPhase } from "./studio-store";
import { TakeControls } from "./take-controls";
import { Transport } from "./transport";
import { WaveformStage } from "./waveform-stage";

/** In all others, the sound or the audio under it is not there to be adjusted. */
const PHASES_TO_ADJUST_IN = new Set<StudioPhase>(["idle", "exporting", "saving", "matching"]);

interface StudioProps {
  /** The project to open, or null to start a blank one. */
  readonly projectId: string | null;
  /** Called once a blank project is stored. */
  readonly onCreated: (id: string) => void;
}

export function Studio({ projectId, onCreated }: StudioProps) {
  const [store] = useState(() => createStudioStore(createBrowserDeps()));
  const isStored = useStore(store, (state) => state.isStored);
  const announceCreation = useEffectEvent(() => {
    onCreated(store.getState().project.id);
  });

  useEffect(() => {
    if (projectId) void store.getState().open(projectId);
    return () => {
      void store.getState().close();
    };
  }, [store, projectId]);

  useEffect(() => {
    if (!isStored) return;
    if (!projectId) announceCreation();
    // Without this, a browser that runs low on space may delete the project.
    void navigator.storage.persist();
  }, [isStored, projectId]);

  useEffect(() => {
    const saveWhenHidden = () => {
      if (document.visibilityState === "hidden") void store.getState().save();
    };
    document.addEventListener("visibilitychange", saveWhenHidden);
    return () => {
      document.removeEventListener("visibilitychange", saveWhenHidden);
    };
  }, [store]);

  return (
    <StudioContext value={store}>
      <StudioScreen />
    </StudioContext>
  );
}

function StudioScreen() {
  const phase = useStudio((state) => state.phase);
  const message = useStudio((state) => state.message);
  const dismissMessage = useStudio((state) => state.dismissMessage);
  const hasVocal = useStudio((state) => state.project.vocal !== null);
  const isPitchOpen = useStudio((state) => state.isPitchOpen);
  const canAdjust = useStudio(
    ({ phase, project }) => PHASES_TO_ADJUST_IN.has(phase) && soundOf(project).pack !== null,
  );
  const cancelTask = useStudio((state) => state.cancelTask);
  const [isAdjusting, setIsAdjusting] = useState(false);
  // It stays closed when the reason is over.
  if (isAdjusting && !(canAdjust && hasVocal)) setIsAdjusting(false);

  if (phase === "missing") {
    return (
      <Notice title={message ? "We couldn't open this project" : "This project isn't here"}>
        <p>{message?.text ?? "It may have been deleted, or it was made in another browser."}</p>
        <ProjectsLink />
      </Notice>
    );
  }
  if (phase === "busy") {
    return (
      <Notice title="This project is open in another tab">
        <p>Close it there, then try again.</p>
        <ProjectsLink />
      </Notice>
    );
  }

  const showPanel = (isOpen: boolean) => {
    setIsAdjusting(isOpen);
    // How a match goes is only said in the panel.
    if (!isOpen && phase === "matching") cancelTask();
  };

  const isRecording = phase === "preparing" || phase === "countdown" || phase === "recording";
  // The key keeps it the same when it moves.
  const actions = <TakeControls key="actions" />;
  return (
    <Panel open={isAdjusting} onOpenChange={showPanel}>
      <div className={cn("flex min-h-dvh flex-col", isAdjusting && panelRoomStyles)}>
        <StudioHeader />
        <main className="flex flex-1 flex-col">
          <h1 className="sr-only">Studio</h1>
          {isRecording ? <RecordingStage /> : isPitchOpen ? <PitchStage /> : <WaveformStage />}
          <div className="flex flex-col gap-8 px-5 py-6 sm:px-10">
            {!isRecording && <Transport />}
            {!isRecording && isPitchOpen && <PitchNotes />}
            {message && <MessageBar {...message} onDismiss={dismissMessage} />}
            {!isRecording && (
              <>
                {!hasVocal && actions}
                <SoundControls />
                <MixControls />
                {hasVocal && actions}
              </>
            )}
          </div>
        </main>
      </div>
      <AdjustPanel />
      <ChooseTakeDialog />
    </Panel>
  );
}

function ProjectsLink() {
  return (
    <Link href="/projects" className="mt-6 inline-block text-foreground underline">
      See your projects
    </Link>
  );
}
