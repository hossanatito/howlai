"use client";

import { toEngineError } from "@howlsai/engine/web";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ConfirmDialog, type Question } from "@/components/confirm-dialog";
import { MessageBar } from "@/components/message-bar";
import { Button } from "@/components/ui/button";
import { Wordmark } from "@/components/wordmark";
import { getServices } from "@/lib/services";
import { describeError } from "../studio/error-messages";
import { formatTime } from "../studio/format";
import { deleteProject } from "./delete-project";
import { assetIdsOf, lengthInFrames, type Project } from "./project";
import { lockProject } from "./project-lock";

const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });

export function ProjectList() {
  const [projects, setProjects] = useState<readonly Project[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [question, setQuestion] = useState<Question | null>(null);

  const report = useCallback((reason: unknown) => {
    setError(describeError(toEngineError(reason).code));
  }, []);

  useEffect(() => {
    const { engine, projects: repository } = getServices();
    repository
      .list()
      .then(async (stored) => {
        setProjects(stored);
        await engine.sweepAssets(stored.flatMap(assetIdsOf));
      })
      .catch(report);
  }, [report]);

  async function remove(project: Project) {
    const services = getServices();
    try {
      await deleteProject({ ...services, lockProject }, project);
      setError(null);
    } catch (reason) {
      report(reason);
    }
    setProjects(await services.projects.list());
  }

  function askToRemove(project: Project) {
    setQuestion({
      title: `Delete "${project.name}"?`,
      body: "Its vocal and beat are deleted from this device. You can't undo this.",
      confirm: "Delete project",
      onConfirm: () => void remove(project),
    });
  }

  return (
    <div className="mx-auto max-w-3xl px-5 pb-16 sm:px-8">
      <header className="py-5">
        <Link href="/" aria-label="HowlsAI home">
          <Wordmark className="text-xl" />
        </Link>
      </header>
      <main>
        <div className="flex flex-wrap items-center justify-between gap-4 py-6">
          <h1 className="font-display text-3xl font-bold [font-stretch:88%]">Projects</h1>
          <Button asChild>
            <Link href="/studio">New project</Link>
          </Button>
        </div>
        {error && (
          <MessageBar
            tone="error"
            text={error}
            onDismiss={() => {
              setError(null);
            }}
          />
        )}
        {projects?.length === 0 && (
          <p className="border-t py-10 text-lg text-muted-foreground">
            Nothing here yet. Start a project and record your first take.
          </p>
        )}
        <ul className="divide-y border-y empty:hidden">
          {projects?.map((project) => (
            <li key={project.id} className="flex items-center gap-4">
              <Link
                href={`/studio?project=${project.id}`}
                className="flex min-w-0 flex-1 flex-col gap-1 py-4 sm:flex-row sm:items-baseline sm:gap-6"
              >
                <span className="truncate text-lg font-medium">{project.name}</span>
                <span className="flex gap-6 text-muted-foreground tabular-nums sm:ml-auto">
                  <span>{formatTime(lengthInFrames(project))}</span>
                  <time dateTime={new Date(project.updatedAt).toISOString()}>
                    {dateFormat.format(project.updatedAt)}
                  </time>
                </span>
              </Link>
              <Button
                variant="ghost"
                aria-label={`Delete ${project.name}`}
                onClick={() => {
                  askToRemove(project);
                }}
              >
                Delete
              </Button>
            </li>
          ))}
        </ul>
      </main>
      <ConfirmDialog
        question={question}
        onClose={() => {
          setQuestion(null);
        }}
      />
    </div>
  );
}
